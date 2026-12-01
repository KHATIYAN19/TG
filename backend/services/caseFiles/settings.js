import CaseFileSettings from "../../models/caseFiles/CaseFileSettings.js";
import { DEFAULT_OFFER, DEFAULT_PRICE_PAISE } from "./pricing.js";

/** The admin's price and offer; the defaults until something is saved. */
export const shopSettings = async () => {
  const saved = await CaseFileSettings.findOne({ key: "main" }).lean();
  return {
    defaultPricePaise: saved?.defaultPricePaise || DEFAULT_PRICE_PAISE,
    offer: { ...DEFAULT_OFFER, ...(saved?.offer?.size ? saved.offer : {}) },
  };
};

export const publicOffer = ({ enabled, size, type, amountPaise, repeat }) => ({ enabled, size, type, amountPaise, repeat });
