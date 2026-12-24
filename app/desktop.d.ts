export {};

type DesktopCustomLora = {
  id: string;
  displayName: string;
  category: "style" | "character";
  loraName: string;
  sha256: string;
  size: number;
  strength: number;
  triggerWords: string;
  sourceNote: string;
  licenseNote: string;
  status: "ready" | "pending";
  validationMessage: string;
  targetBranch: "fl2va" | "ref2va" | "h3" | "unknown";
  importedAt: string;
  enabled: boolean;
};

type DesktopLongVideoMedia = {
  filename: string;
  subfolder: string;
  type: "output";
  outputDirectory?: string;
  size?: number;
  mtimeMs?: number;
};

type DesktopLongVideoVersion = {
  id: string;
  number: number;
  prompt: string;
  mode: "single" | "double";
  status: "waiting" | "queued" | "success" | "error";
  promptId?: string;
  frames?: number;
  actualSeconds?: number;
  media?: DesktopLongVideoMedia;
  error?: string;
  latentChainId: string;
  latentClipIndex: number;
  createdAt: number;
};

type DesktopLongVideoProject = {
  id: string;
  chainId: string;
  title: string;
  status: "draft" | "running" | "failed" | "assembling" | "success" | "partial";
  segmentCount: number;
  segments: Array<{
    index: number;
    id?: string;
    prompt?: string;
    seconds?: number;
    status: "waiting" | "queued" | "success" | "error";
    promptId?: string;
    frames?: number;
    actualSeconds?: number;
    lastFrameStored?: string;
    media?: DesktopLongVideoMedia;
    error?: string;
    versions?: DesktopLongVideoVersion[];
    selectedVersionId?: string;
    draftPrompt?: string;
    draftMode?: "single" | "double";
  }>;
  firstFrameStored?: string;
  references?: Array<{ name: string; stored: string }>;
  assemblyPromptId?: string;
  assemblyChainId?: string;
  finalMedia?: DesktopLongVideoMedia;
  selectionDirty?: boolean;
  versionJob?: { segmentIndex: number; versionId: string; promptId: string; chainId: string };
  error?: string;
  config?: {
    resolution: "480p" | "720p" | "1080p" | "custom";
    ratio: "16:9" | "9:16" | "1:1" | "4:3" | "3:4";
    customWidth: number;
    customHeight: number;
    steps: number;
    seed: number;
    accelerationModel: string;
    sage: boolean;
    teSpeed?: boolean;
    spectrum: boolean;
  };
  createdAt: number;
  updatedAt: number;
  recovered?: boolean;
};

declare global {
  interface Window {
    h3Desktop?: {
      getInfo(): Promise<{
        version: string;
        comfyUrl: string;
        backendProfiles: Array<{
          id: string;
          name: string;
          launcher: string;
          url: string;
        }>;
        selectedBackendId: string;
        autoStartBackend: boolean;
        logsPath: string;
        historyPath: string;
        output: {
          outputDirectory: string;
          defaultOutputDirectory: string;
          custom: boolean;
          available: boolean;
          freeBytes: number;
          managed: boolean;
        };
        digitalHumanAudio: {
          ready: boolean;
          mediaReady: boolean;
          reason: string;
          mediaReason: string;
          model: string;
          processor: string;
        };
        hardware: {
          gpu: { name: string; driver: string; memoryMiB: number } | null;
          ramGiB: number;
        };
      }>;
      setComfyUrl(value: string): Promise<boolean>;
      detectComfyUi(): Promise<Array<{
        url: string;
        version: string;
        device: string;
        h3Ready: boolean;
        turbo: boolean;
        spectrum: boolean;
        rtx: boolean;
      }>>;
      chooseBackendLauncher(): Promise<{
        backendProfiles: Array<{ id: string; name: string; launcher: string; url: string }>;
        selectedBackendId: string;
      }>;
      selectBackendProfile(profileId: string): Promise<string>;
      removeBackendProfile(profileId: string): Promise<{
        backendProfiles: Array<{ id: string; name: string; launcher: string; url: string }>;
        selectedBackendId: string;
      }>;
      setAutoStartBackend(enabled: boolean): Promise<boolean>;
      startBackend(profileId?: string): Promise<{
        url: string;
        version: string;
        device: string;
        h3Ready: boolean;
        turbo: boolean;
        spectrum: boolean;
        rtx: boolean;
      }>;
      stopBackend(profileId?: string): Promise<{
        ok: boolean;
        alreadyOffline: boolean;
        url: string;
        pid: number;
      }>;
      chooseOutputDirectory(): Promise<{
        outputDirectory: string;
        defaultOutputDirectory: string;
        custom: boolean;
        available: boolean;
        freeBytes: number;
        managed: boolean;
      }>;
      resetOutputDirectory(): Promise<{
        outputDirectory: string;
        defaultOutputDirectory: string;
        custom: boolean;
        available: boolean;
        freeBytes: number;
        managed: boolean;
      }>;
      openOutputDirectory(): Promise<string>;
      loadHistory(): Promise<unknown[]>;
      saveHistory(items: unknown[]): Promise<number>;
      loadDraft(): Promise<Record<string, unknown> | null>;
      saveDraft(draft: Record<string, unknown>): Promise<boolean>;
      saveDraftAsset(payload: { name: string; bytes: ArrayBuffer }): Promise<{ stored: string; originalName: string; size: number }>;
      loadDigitalHumanTasks(): Promise<Record<string, unknown>[]>;
      saveDigitalHumanTasks(tasks: Record<string, unknown>[]): Promise<number>;
      separateDigitalHumanAudio(payload: { taskId: string; originalMusicAsset: string; preparedConditioningAsset?: string; kind: "music" | "speech" }): Promise<{
        ok: true;
        conditioningAudio: string;
        sourceSeconds: number;
        vocalSilences: Array<{ startSeconds: number; endSeconds: number }>;
        prerollFrames: number;
        prerollSilenceFrames: number;
        component: { model: string; modelSha256: string; processor: string };
      }>;
      prepareDigitalHumanIndependentSingingAudio(payload: { taskId: string; singingShots: Array<{ shotIndex: number; sourceStartFrame: number; sourceEndFrame: number }> }): Promise<Array<{ shotIndex: number; sourceStartFrame: number; sourceEndFrame: number; conditioningAudio: string }>>;
      processDigitalHumanAudioTool(payload: { taskId: string; title: string; sourceAudioAsset: string; startSeconds: number; endSeconds: number; separate: boolean }): Promise<{
        ok: true;
        sourceSeconds: number;
        startSeconds: number;
        endSeconds: number;
        outputs: Array<{ role: "mix" | "vocals" | "accompaniment"; filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number }>;
      }>;
      loadLatestDigitalHumanAudioToolResult(): Promise<Array<{ role: "mix" | "vocals" | "accompaniment"; filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number }>>;
      importDigitalHumanAudioToolResult(payload: {
        sourceMedia: { filename: string; subfolder: string; type: "output"; outputDirectory?: string };
        conditioningMedia?: { filename: string; subfolder: string; type: "output"; outputDirectory?: string };
      }): Promise<{ ok: true; sourceAsset: string; conditioningAsset?: string; sourceSeconds: number; filename: string }>;
      findDigitalHumanOutput(taskId: string): Promise<{
        filename: string;
        subfolder: string;
        type: "output";
        outputDirectory: string;
        size: number;
        mtimeMs: number;
      } | null>;
      findDigitalHumanSegmentReviewOutput(taskId: string, segmentIndex: number): Promise<{
        filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number;
      } | null>;
      finalizeDigitalHumanVideo(payload: {
        taskId: string;
        title: string;
        originalMusicAsset: string;
        modelMedia: { filename: string; subfolder: string; type: "output"; outputDirectory?: string };
        independentShots?: Array<{ sampleFrames: number; deliveryFrames: number }>;
      }): Promise<{
        ok: true;
        sourceSeconds: number;
        actualSeconds: number;
        media: { filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number };
      }>;
      finalizeDigitalHumanGeneratedVideo(payload: {
        taskId: string;
        title: string;
        targetSeconds: number;
        modelMedia: { filename: string; subfolder: string; type: "output"; outputDirectory?: string };
      }): Promise<{
        ok: true;
        targetSeconds: number;
        actualSeconds: number;
        media: { filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number };
      }>;
      buildDigitalHumanSegmentReviews(payload: {
        taskId: string;
        finalMedia: { filename: string; subfolder: string; type: "output"; outputDirectory?: string };
        segments: Array<{ index: number; startSeconds: number; durationSeconds: number }>;
      }): Promise<{
        ok: true;
        reviews: Array<{ index: number; startSeconds: number; durationSeconds: number; media: { filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number } }>;
      }>;
      finalizeDigitalHumanSegmentReview(payload: {
        taskId: string;
        segmentIndex: number;
        sourceAudioAsset?: string;
        startSeconds: number;
        durationSeconds: number;
        modelMedia: { filename: string; subfolder: string; type: "output"; outputDirectory?: string };
      }): Promise<{ ok: true; startSeconds: number; actualSeconds: number; media: { filename: string; subfolder: string; type: "output"; outputDirectory: string; size: number; mtimeMs: number } }>;
      listCustomLoras(): Promise<DesktopCustomLora[]>;
      importCustomLora(payload: {
        displayName?: string;
        category: "style" | "character";
        strength: number;
        triggerWords?: string;
        sourceNote?: string;
        licenseNote?: string;
      }): Promise<{ canceled: boolean; duplicate?: boolean; item?: DesktopCustomLora; items: DesktopCustomLora[] }>;
      updateCustomLora(payload: {
        id: string;
        displayName?: string;
        category?: "style" | "character";
        strength?: number;
        triggerWords?: string;
        sourceNote?: string;
        licenseNote?: string;
        enabled?: boolean;
      }): Promise<DesktopCustomLora[]>;
      deleteCustomLora(payload: { id: string }): Promise<DesktopCustomLora[]>;
      scanOutputVideos(): Promise<unknown[]>;
      listLongVideoProjects(): Promise<DesktopLongVideoProject[]>;
      listDeletedLongVideoProjects(): Promise<string[]>;
      saveLongVideoProject(project: DesktopLongVideoProject): Promise<DesktopLongVideoProject>;
      deleteLongVideoProject(chainId: string): Promise<{ ok: true; chainId: string; deletedAt: number }>;
      prepareLongVideoSegmentVersion(payload: {
        projectChainId: string;
        targetChainId: string;
        segmentIndex: number;
        mode: "single" | "double";
        previousVersions: Array<{ chainId: string; clipIndex: number }>;
        nextMedia?: DesktopLongVideoMedia;
      }): Promise<{ chainId: string; lastFrameStored?: string }>;
      prepareLongVideoAssemblyVersion(payload: {
        projectChainId: string;
        targetChainId: string;
        versions: Array<{ chainId: string; clipIndex: number }>;
      }): Promise<{ chainId: string; segmentCount: number }>;
      findLongVideoOutput(chainId: string): Promise<{
        filename: string;
        subfolder: string;
        type: "output";
        outputDirectory: string;
        size: number;
        mtimeMs: number;
      } | null>;
      trashOutput(media: {
        filename: string;
        subfolder: string;
        type: string;
        outputDirectory?: string;
      }): Promise<{
        ok: boolean;
        missing: boolean;
      }>;
      openMediaFile(media: {
        filename: string;
        subfolder: string;
        type: string;
        outputDirectory?: string;
      }): Promise<string>;
      showMediaInFolder(media: {
        filename: string;
        subfolder: string;
        type: string;
        outputDirectory?: string;
      }): Promise<boolean>;
      openComfyUi(): Promise<void>;
      openLogs(): Promise<void>;
      openManual(): Promise<string>;
      openTutorial(): Promise<string>;
      openLongVideoPromptGuide(): Promise<string>;
    };
  }
}
