/* An order line is a book, a product or a printed bundle. These say which, and where its figures live. */
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsProduct from "../../../models/kids/KidsProduct.js";

export const kindOf = (item) => (item.product ? "product" : item.bundle ? "bundle" : "book");
export const itemId = (item) => item.product || item.bundle || item.book;
/* A printable book is a download: nothing to ship, stock or send back. */
export const isDownload = (item) => item.format === "digital";
/* What the cart calls this line. */
export const cartKindOf = (item) => (isDownload(item) ? "printable" : kindOf(item));

const MODELS = { book: KidsBook, product: KidsProduct, bundle: KidsBundle };
export const itemModel = (item) => MODELS[kindOf(item)];

/*
  Where a line's stock is kept: one place for a book or product, one for EACH book of a bundle.
  `path` is where the order remembers how many were taken from there.
*/
export const holdingsOf = (item, index = 0) => {
  if (isDownload(item)) return [];
  const printed = { Model: KidsBook, prefix: "formats.physical." };
  if (item.bundle) {
    return (item.parts || []).map((part, j) => ({ ...printed, id: part.book, title: part.title, taken: part.stockTaken || 0, path: `items.${index}.parts.${j}.stockTaken` }));
  }
  const home = item.product ? { Model: KidsProduct, prefix: "" } : printed;
  return [{ ...home, id: itemId(item), title: item.title, taken: item.stockTaken || 0, path: `items.${index}.stockTaken` }];
};

/* A download stays available until its money is given back. */
export const stillBought = (item) => activeQuantity(item) - (item.returnedQuantity || 0) > 0;

/* Units of a line that are still on the order. */
export const activeQuantity = (item) => Math.max(0, (item.quantity || 1) - (item.cancelledQuantity || 0));

/* "Space Flash Cards + 2 more" */
export const itemsTitle = (order) =>
  order.bundle?.title || (order.items.length > 1 ? `${order.items[0].title} + ${order.items.length - 1} more` : order.items[0].title);

/* Looks up what many lines point at, at once. Returns id -> document. */
export const itemDocs = async (items, select) => {
  const found = await Promise.all(Object.entries(MODELS).map(([kind, Model]) => {
    const ids = [...new Set(items.filter((i) => kindOf(i) === kind && itemId(i)).map((i) => String(itemId(i))))];
    return ids.length ? Model.find({ _id: { $in: ids } }).select(select) : [];
  }));
  return new Map(found.flat().map((d) => [String(d._id), d]));
};
