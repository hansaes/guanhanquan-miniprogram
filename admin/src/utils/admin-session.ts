export const sessionTokenKey = import.meta.env.MODE === "debug" ? "ghq_debug_admin_token" : "ghq_admin_token";
export const sessionUserKey = import.meta.env.MODE === "debug" ? "ghq-debug-admin-user" : "ghq-admin-user";

export function clearAdminSession() {
  localStorage.removeItem(sessionTokenKey);
  localStorage.removeItem(sessionUserKey);
}

export function expireAdminSession() {
  clearAdminSession();
  const current = window.location.hash.slice(1);
  if (!current.startsWith("/login")) {
    window.location.replace(`${window.location.pathname}${window.location.search}#/login?redirect=${encodeURIComponent(current || "/overview")}`);
  }
}
