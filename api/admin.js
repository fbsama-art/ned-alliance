import { adminPage, loginPage, selectedBoard } from "../lib/admin-page.js";
import {
  adminPasswordReady,
  checkAdminPassword,
  clearSession,
  createSession,
  hasAdminSession,
} from "../lib/admin-auth.js";
import { participationScores } from "../lib/participation.js";
import { boardFromForm, loadBoard, saveBoard } from "../lib/rankings-store.js";

function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      ...extraHeaders,
    },
  });
}

function redirect(location, extraHeaders = {}) {
  return new Response(null, {
    status: 303,
    headers: {
      location,
      "cache-control": "private, no-store",
      ...extraHeaders,
    },
  });
}

async function showAdmin(request) {
  const url = new URL(request.url);
  const [board, participation] = await Promise.all([loadBoard(), participationScores()]);
  return html(
    adminPage({
      board,
      participation,
      saved: url.searchParams.get("saved") === "1",
      failed: url.searchParams.get("failed") === "1",
      selected: selectedBoard(url.searchParams.get("board")),
    }),
  );
}

export async function GET(request) {
  if (!(await hasAdminSession(request))) {
    const url = new URL(request.url);
    return html(
      loginPage({
        failed: url.searchParams.get("failed") === "1",
        missing: !adminPasswordReady(),
      }),
    );
  }
  return showAdmin(request);
}

export async function POST(request) {
  const form = await request.formData();
  const action = String(form.get("action") || "");

  if (action === "login") {
    if (!adminPasswordReady() || !checkAdminPassword(form.get("password"))) {
      return redirect("/admin?failed=1");
    }
    const cookie = await createSession(request);
    return redirect("/admin", { "set-cookie": cookie });
  }

  if (action === "logout") {
    const cookie = await clearSession(request);
    return redirect("/admin", { "set-cookie": cookie });
  }

  if (!(await hasAdminSession(request))) {
    return redirect("/admin");
  }

  if (action === "save") {
    try {
      await saveBoard(boardFromForm(form));
      const board = selectedBoard(form.get("board"));
      return redirect(`/admin?saved=1&board=${encodeURIComponent(board)}`);
    } catch (_err) {
      const board = selectedBoard(form.get("board"));
      return redirect(`/admin?failed=1&board=${encodeURIComponent(board)}`);
    }
  }

  return redirect("/admin");
}
