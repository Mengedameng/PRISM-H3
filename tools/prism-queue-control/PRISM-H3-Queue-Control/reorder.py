import heapq


class QueueOrderConflict(ValueError):
    pass


def reorder_queue_items(queue_items, requested_prompt_ids):
    """Return a heap whose pop order matches requested_prompt_ids.

    Existing priority numbers are reassigned instead of creating new prompts or
    changing any prompt payload. The caller must hold the PromptQueue mutex.
    """
    if not isinstance(requested_prompt_ids, list):
        raise QueueOrderConflict("prompt_ids must be a list")
    if any(not isinstance(prompt_id, str) or not prompt_id.strip() for prompt_id in requested_prompt_ids):
        raise QueueOrderConflict("prompt_ids must contain non-empty strings")
    if len(requested_prompt_ids) != len(set(requested_prompt_ids)):
        raise QueueOrderConflict("prompt_ids must not contain duplicates")

    current_items = sorted(queue_items)
    current_prompt_ids = [item[1] for item in current_items]
    if len(requested_prompt_ids) != len(current_prompt_ids) or set(requested_prompt_ids) != set(current_prompt_ids):
        raise QueueOrderConflict("waiting queue changed")

    items_by_prompt_id = {item[1]: item for item in current_items}
    priorities = [item[0] for item in current_items]
    reordered = []
    for priority, prompt_id in zip(priorities, requested_prompt_ids):
        item = items_by_prompt_id[prompt_id]
        reordered.append((priority, *item[1:]))
    heapq.heapify(reordered)
    return reordered

