// The one API the app uses: the real backend, or the mock, chosen by NEXT_PUBLIC_API_MODE.
import { config, isMock } from "@/lib/config";
import { createLiveApi } from "./client";
import type { Api } from "./contract";
import { createMockApi } from "./mock";

export const api: Api = isMock
  ? createMockApi()
  : createLiveApi({ baseUrl: config.NEXT_PUBLIC_API_BASE_URL ?? "" });

export { ApiError } from "./client";
export * from "./contract";
