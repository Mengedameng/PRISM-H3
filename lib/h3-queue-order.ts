export function previewQueueOrder(
  promptIds: string[],
  sourcePromptId: string,
  targetPromptId: string,
  insertAfterTarget: boolean,
) {
  if (sourcePromptId === targetPromptId
    || !promptIds.includes(sourcePromptId)
    || !promptIds.includes(targetPromptId)) return promptIds;
  const nextPromptIds = promptIds.filter((promptId) => promptId !== sourcePromptId);
  const targetIndex = nextPromptIds.indexOf(targetPromptId);
  nextPromptIds.splice(targetIndex + (insertAfterTarget ? 1 : 0), 0, sourcePromptId);
  return nextPromptIds;
}
