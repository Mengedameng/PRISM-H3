from aiohttp import web
from server import PromptServer

from .reorder import QueueOrderConflict, reorder_queue_items


@PromptServer.instance.routes.post("/prism/queue/reorder")
async def prism_reorder_waiting_queue(request):
    try:
        payload = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "invalid_json"}, status=400)

    prompt_ids = payload.get("prompt_ids")
    if not isinstance(prompt_ids, list) or len(prompt_ids) > 500:
        return web.json_response({"ok": False, "error": "invalid_prompt_ids"}, status=400)

    prompt_queue = PromptServer.instance.prompt_queue
    with prompt_queue.mutex:
        try:
            prompt_queue.queue = reorder_queue_items(prompt_queue.queue, prompt_ids)
        except QueueOrderConflict:
            current_prompt_ids = [item[1] for item in sorted(prompt_queue.queue)]
            return web.json_response({
                "ok": False,
                "error": "waiting_queue_changed",
                "prompt_ids": current_prompt_ids,
            }, status=409)
        prompt_queue.server.queue_updated()
        confirmed_prompt_ids = [item[1] for item in sorted(prompt_queue.queue)]

    return web.json_response({"ok": True, "prompt_ids": confirmed_prompt_ids})


NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
