import { DEFAULT_GUIDANCE_SETTINGS } from "../../../config/ca/guidance.js";
import CaGuidanceSettings from "../../../models/ca/CaGuidanceSettings.js";

const merge = (saved) =>
  Object.fromEntries(
    Object.entries(DEFAULT_GUIDANCE_SETTINGS).map(([key, fallback]) => {
      const value = saved?.[key] ?? fallback;
      return [key, Array.isArray(value) ? [...value] : value];
    })
  );

/* Read on every check, so a change by an admin applies to the very next request. */
export const getGuidanceSettings = async () => merge(await CaGuidanceSettings.findById("guidance").lean());

export const saveGuidanceSettings = async (changes, adminId) =>
  merge(
    await CaGuidanceSettings.findByIdAndUpdate(
      "guidance",
      { $set: { ...changes, updatedBy: adminId } },
      { upsert: true, new: true }
    ).lean()
  );
