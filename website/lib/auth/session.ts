import "server-only";
import { cookies } from "next/headers";
import { api, SESSION_COOKIE, type User } from "@/lib/api";

/**
 * The signed-in user for this request, confirmed with the backend (GET /me), or null.
 * Server components only. Calling it makes the page dynamic, which is what protected pages want.
 */
export async function getSessionUser(): Promise<User | null> {
  const jar = await cookies();
  if (!jar.get(SESSION_COOKIE)?.value) return null;
  const cookie = jar
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join("; ");
  return api.me({ cookie });
}
