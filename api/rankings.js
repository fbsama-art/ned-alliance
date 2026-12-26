import { publicBoard } from "../lib/rankings-store.js";

export async function GET() {
  try {
    const board = await publicBoard();
    return Response.json(board, {
      headers: {
        "cache-control": "no-store",
      },
    });
  } catch (_err) {
    return Response.json({ error: "rankings unavailable" }, { status: 503 });
  }
}
