import axios from "axios";
import { API_ROOT } from "../arena/api";

/* The shop needs no account. */
export const shopHttp = axios.create({ baseURL: `${API_ROOT}/api/case-files`, timeout: 30000 });

export const messageOf = (error, fallback = "Something went wrong. Please try again.") =>
  error?.response?.data?.message || (!error?.response ? "Unable to reach the server. Check your connection." : fallback);
