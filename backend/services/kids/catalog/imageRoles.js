/*
  Which picture is which. Every catalogue image can carry an explicit role, so a page never has to guess
  from position. A picture without one keeps the meaning of the slot it sits in: media.cover is the front
  cover, media.backCover the back, and an unmarked gallery picture is a "lifestyle" shot until someone says otherwise.
*/
export const IMAGE_ROLES = ["cover", "inside", "lifestyle", "back", "contents"]; // contents = what is in the box
const RANK = { cover: 0, inside: 1, lifestyle: 2, contents: 3, back: 4 };

export const isRole = (value) => IMAGE_ROLES.includes(value);

/* Every image of a book with its effective role, front cover first, then inside pages, lifestyle shots, back cover. */
export const roledImages = (doc) => {
  const media = doc.media || {};
  const all = [
    media.cover?.key && { asset: media.cover, role: isRole(media.cover.role) ? media.cover.role : "cover" },
    ...(media.gallery || []).map((asset) => ({ asset, role: isRole(asset.role) ? asset.role : "lifestyle" })),
    media.backCover?.key && { asset: media.backCover, role: isRole(media.backCover.role) ? media.backCover.role : "back" },
  ].filter(Boolean);
  return all.map((x, position) => ({ ...x, position })).sort((a, b) => RANK[a.role] - RANK[b.role] || a.position - b.position);
};

/* The front cover: the first picture whose role is "cover". */
export const frontCover = (doc) => roledImages(doc).find((x) => x.role === "cover")?.asset || null;
