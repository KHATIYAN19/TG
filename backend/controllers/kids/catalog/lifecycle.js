/*
  draft -> published -> archived, plus the trash. Books and bundles share these steps:
    publish    only when complete            unpublish  back to draft
    archive    retired, kept for records     trash      hidden, can be restored (as a draft)
    permanent  from anywhere (trash or not), only if never sold, confirmed by typing the slug
*/
import { KidsError, handle } from "../../../services/kids/errors.js";
import { assetsOf, deleteUnusedFiles } from "../../../services/kids/catalog/media.js";
import { findOrFail, notReady, record } from "../../../services/kids/catalog/common.js";
import KidsCatalogLog from "../../../models/kids/KidsCatalogLog.js";
import { bulkSchema, reorderSchema, permanentDeleteSchema } from "./schemas.js";

const wrongState = (message) => new KidsError(409, "INVALID_STATE", message);

/*
  publishProblems(doc)  -> issues that stop publishing
  guardRemoval(doc, action) -> throws if taking it out of the store would break something
  afterDelete(doc)      -> clears whatever still points at a permanently deleted one
  view(doc)             -> the JSON sent back
*/
export const createLifecycle = ({ entity, label, Model, publishProblems, guardRemoval = async () => {}, afterDelete = async () => {}, view }) => {
  const actions = {
    publish: async (doc) => {
      if (doc.status === "published") throw wrongState("It is already published.");
      const issues = await publishProblems(doc);
      if (issues.length) throw notReady(issues);
      doc.status = "published";
      doc.publishedAt ||= new Date();
    },
    unpublish: async (doc) => {
      if (doc.status !== "published") throw wrongState("Only something published can be unpublished.");
      await guardRemoval(doc, "unpublish");
      doc.status = "draft";
    },
    archive: async (doc) => {
      if (doc.status === "archived") throw wrongState("It is already archived.");
      await guardRemoval(doc, "archive");
      doc.status = "archived";
    },
    trash: async (doc, req) => {
      await guardRemoval(doc, "trash");
      doc.status = "draft";
      doc.deletedAt = new Date();
      doc.deletedBy = req.kidsUser._id;
    },
    restore: async (doc) => {
      if (!doc.deletedAt) throw wrongState("It is not in the trash.");
      doc.deletedAt = null;
      doc.deletedBy = null;
      doc.status = "draft";
    },
    feature: async (doc) => { doc.merchandising.isFeatured = true; },
    unfeature: async (doc) => { doc.merchandising.isFeatured = false; },
  };

  const run = async (req, id, action) => {
    const doc = await findOrFail(Model, id, label, { trashed: action === "restore" });
    await actions[action](doc, req);
    doc.updatedBy = req.kidsUser._id;
    await doc.save();
    await record(req, entity, doc._id, action);
    return doc;
  };

  const route = (action, message) =>
    handle(async (req, res) => {
      const doc = await run(req, req.params.id, action);
      res.json({ success: true, message, [entity]: await view(doc) });
    });

  return {
    publish: route("publish", `${label} published.`),
    unpublish: route("unpublish", `${label} moved back to draft.`),
    archive: route("archive", `${label} archived.`),
    restore: route("restore", `${label} restored as a draft.`),
    trash: route("trash", `${label} moved to the trash.`),

    permanentDelete: handle(async (req, res) => {
      const { confirmSlug } = permanentDeleteSchema.parse(req.body);
      const doc = await findOrFail(Model, req.params.id, label, { trashed: true });
      if (doc.stats.unitsSold > 0) {
        throw new KidsError(409, "HAS_SALES", "It has been sold, so its record must be kept for those orders. Archive it or move it to the trash instead.");
      }
      if (confirmSlug !== doc.slug) {
        throw new KidsError(400, "CONFIRMATION_MISMATCH", `Type the slug "${doc.slug}" to delete it for good.`);
      }
      await guardRemoval(doc, "delete");

      const keys = assetsOf(doc).map((a) => a.key);
      await Model.deleteOne({ _id: doc._id });
      await record(req, entity, doc._id, "permanent_delete", { title: doc.title, slug: doc.slug });
      await afterDelete(doc);
      await deleteUnusedFiles(keys);
      res.json({ success: true, message: `${label} deleted for good.` });
    }),

    /* One action on many. Each succeeds or fails on its own. */
    bulk: handle(async (req, res) => {
      const { action, ids } = bulkSchema.parse(req.body);
      const results = [];
      for (const id of ids) {
        try {
          await run(req, id, action);
          results.push({ id, ok: true });
        } catch (error) {
          if (!(error instanceof KidsError) && error.name !== "VersionError") console.error("[kids] bulk:", error);
          results.push({
            id, ok: false,
            code: error instanceof KidsError ? error.code : "FAILED",
            message: error instanceof KidsError ? error.message : "Could not update this one.",
            ...(error.extra?.issues && { issues: error.extra.issues }),
          });
        }
      }
      const done = results.filter((r) => r.ok).length;
      res.json({ success: true, done, failed: results.length - done, results });
    }),

    reorder: handle(async (req, res) => {
      const { items } = reorderSchema.parse(req.body);
      const result = await Model.bulkWrite(
        items.map(({ id, position }) => ({
          updateOne: { filter: { _id: id, deletedAt: null }, update: { $set: { "merchandising.position": position, updatedBy: req.kidsUser._id } } },
        }))
      );
      res.json({ success: true, updated: result.matchedCount });
    }),

    history: handle(async (req, res) => {
      const logs = await KidsCatalogLog.find({ entity, entityId: req.params.id })
        .sort({ createdAt: -1, _id: -1 }).limit(200).populate("actor", "name email");
      res.json({
        success: true,
        history: logs.map((l) => ({
          action: l.action, details: l.details || null, at: l.createdAt,
          by: l.actor ? { id: String(l.actor._id), name: l.actor.name, email: l.actor.email } : null,
        })),
      });
    }),
  };
};
