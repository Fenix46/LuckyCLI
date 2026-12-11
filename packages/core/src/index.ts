/**
 * @luckycli/core — the provider-agnostic agent engine.
 *
 * Importing this module registers all built-in providers, so the public API is
 * ready to use: load config, build credentials, get a provider, run the Agent.
 */

// Package version (single source of truth: core's package.json).
export { CORE_VERSION } from "./version.js";
export { detectProjectFacts, renderProjectFacts } from "./project-facts.js";
export type { ProjectFacts } from "./project-facts.js";

// Provider layer (also triggers built-in provider registration on import).
export * from "./providers/index.js";

// Agent loop.
export { Agent } from "./agent/agent.js";
export type { AgentConfig, ToolApproval, VerificationMode } from "./agent/agent.js";
export type { AgentEvent, CompactionResult, ContextStatus } from "./agent/types.js";

// Tools.
export { ToolRegistry } from "./tools/registry.js";
export {
  DEFAULT_TOOL_PERMISSION_POLICY,
  commandPrefix,
  matchesWildcard,
  parseToolPermissionPolicyEnv,
  resolveToolPermission,
} from "./tools/permissions.js";
export type { ToolPermission, ToolPermissionPolicy } from "./tools/permissions.js";
export {
  evaluateCommand,
  matchesCommandPattern,
  mergeCommandRules,
  parseCommandRulesEnv,
} from "./tools/command-policy.js";
export type { CommandAction, CommandRules, CommandVerdict } from "./tools/command-policy.js";
export { FileStateLedger, contentHash } from "./tools/file-state.js";
export type { FileStateCheck } from "./tools/file-state.js";
export {
  MAX_PERSISTED_OUTPUT_BYTES,
  TOOL_RESULTS_DIR,
  persistToolOutput,
} from "./tools/output-store.js";
export type { PersistedToolOutput } from "./tools/output-store.js";
export { defineTool } from "./tools/types.js";
export type {
  AskUserRequest,
  SpawnAgentRequest,
  SpawnAgentResult,
  Tool,
  ToolContext,
  ToolResult,
  ToolResultMetadata,
} from "./tools/types.js";
export { diffLines, fileDiff } from "./diff.js";
export type { DiffHunk, DiffLine, FileDiff } from "./diff.js";
export {
  defaultToolRegistry,
  execTool,
  processTool,
  readFileTool,
  writeFileTool,
  editFileTool,
  applyPatchTool,
  notebookEditTool,
  computerTool,
  listDirTool,
  globTool,
  grepTool,
  httpFetchTool,
  webSearchTool,
  lspTool,
  taskCreateTool,
  taskListTool,
  taskGetTool,
  taskUpdateTool,
  presentPlanTool,
  spawnAgentTool,
  projectMemoryTool,
  graphQueryTool,
  graphOverviewTool,
  skillSearchTool,
  skillLoadTool,
  askUserTool,
  toolSearchTool,
  previewPatch,
  replaceSnippet,
} from "./tools/builtin/index.js";
export type { PlanProposal, PlanDecision, PlanTask } from "./agent/plan.js";

// Sub-agents.
export {
  AgentProfileSchema,
  agentsRootDir,
  deleteProfile,
  getProfile,
  listProfiles,
  sanitizeProfileName,
  saveProfile,
  seedDefaultProfiles,
} from "./agents/profiles.js";
export type { AgentProfile, NewAgentProfile } from "./agents/profiles.js";
export { runSubAgent } from "./agents/runner.js";
export type { SubAgentRequest, SubAgentResult } from "./agents/runner.js";

// Agent workflow contracts.
export {
  CheckpointFileSchema,
  CheckpointSchema,
  VerificationCheckSchema,
  VerificationResultSchema,
  WORKFLOW_STATUSES,
  WorkflowStatusSchema,
  parseCheckpoint,
  parseVerificationResult,
} from "./workflow/types.js";
export type {
  Checkpoint,
  CheckpointFile,
  VerificationCheck,
  VerificationResult,
  WorkflowStatus,
} from "./workflow/types.js";
export {
  createSnapshot,
  loadSnapshot,
  readSnapshotFile,
  SNAPSHOT_FORMAT_VERSION,
} from "./workflow/snapshot.js";
export type { CreateSnapshotOptions } from "./workflow/snapshot.js";
export {
  restoreSnapshot,
  RestoreConflictError,
  RESTORE_POLICIES,
} from "./workflow/restore.js";
export type {
  RestoreConflict,
  RestorePolicy,
  RestoreResult,
} from "./workflow/restore.js";
export {
  DEFAULT_VERIFICATION_OUTPUT_CHARS,
  DEFAULT_VERIFICATION_TIMEOUT_MS,
  resolveVerificationCommands,
  runVerification,
  runVerificationCommand,
} from "./workflow/verify.js";
export type {
  VerificationCommand,
  VerificationEvent,
  VerificationRunnerOptions,
  VerificationSource,
} from "./workflow/verify.js";
export {
  collectReviewDiff,
  DEFAULT_REVIEW_MAX_CHARS,
  DEFAULT_REVIEW_MAX_FILES,
} from "./workflow/review-diff.js";
export type {
  ReviewDiffFile,
  ReviewDiffOptions,
  ReviewDiffResult,
  ReviewDiffSource,
} from "./workflow/review-diff.js";
export {
  buildReviewPrompt,
  parseReviewResponse,
  REVIEW_CATEGORIES,
  REVIEW_SEVERITIES,
  ReviewFindingSchema,
  ReviewReportSchema,
} from "./workflow/review.js";
export type { ReviewFinding, ReviewReport } from "./workflow/review.js";

export {
  attachSessionCheckpoint,
  getSessionCheckpoint,
  listSessionCheckpoints,
  removeSessionCheckpoint,
} from "./session/store.js";

// Language servers.
export {
  LSP_OPERATIONS,
  LspClient,
  LspManager,
  disposeLspManagers,
  getLspManager,
  loadLspConfig,
  serverExtensions,
} from "./lsp/index.js";
export type {
  LoadedLspConfig,
  LspClientOptions,
  LspConfig,
  LspOperation,
  LspRequest,
  LspResult,
  LspServerConfig,
  LspService,
} from "./lsp/index.js";

// Lifecycle hooks.
export {
  HOOK_EVENTS,
  EMPTY_HOOK_RESULT,
  createHookRunner,
  describeHookConfig,
  isHookEvent,
  loadHookConfig,
  parseHookStdout,
} from "./hooks/index.js";
export type {
  HookCommand,
  HookConfig,
  HookConfigSource,
  HookEvent,
  HookHandler,
  HookHttp,
  HookInput,
  HookMatcher,
  HookPrompt,
  HookResult,
  HookRunner,
  HookRunnerOptions,
  LoadedHookConfig,
} from "./hooks/index.js";

// Git worktrees.
export {
  WORKTREE_DIR,
  createWorktree,
  listWorktrees,
  removeWorktree,
  repoRoot,
  sanitizeWorktreeName,
  worktreeRoot,
} from "./worktree.js";
export type { WorktreeInfo } from "./worktree.js";

export {
  TASK_STATUSES,
  TaskSchema,
  TaskStatusSchema,
  cleanupOrphanTaskLists,
  createTask,
  deleteTask,
  getActiveTaskListId,
  getTask,
  listTasks,
  onTasksUpdated,
  resetTaskList,
  sanitizePathComponent,
  setActiveTaskListId,
  tasksDirFor,
  tasksRootDir,
  updateTask,
} from "./tasks/store.js";
export type { NewTask, Task, TaskStatus } from "./tasks/store.js";

export {
  PROJECT_MEMORY_DIR,
  PROJECT_MEMORY_FILE,
  appendProjectMemory,
  appendProjectMemoryToSystemPrompt,
  ensureProjectMemoryFile,
  projectMemoryPath,
  replaceProjectMemory,
} from "./project-memory.js";
export type { ProjectMemory } from "./project-memory.js";
export {
  appendProjectInstructionsToSystemPrompt,
  loadProjectInstructions,
  PROJECT_INSTRUCTION_FILES,
} from "./project-instructions.js";
export type { ProjectInstructionFile } from "./project-instructions.js";

// Native knowledge graph (schema + on-disk store).
export {
  CONFIDENCES,
  GRAPH_FORMAT_VERSION,
  KNOWN_RELATIONS,
  NODE_KINDS,
  assertValidGraph,
  emptyGraph,
  makeNodeId,
  parseGraph,
  validateGraph,
} from "./graph/types.js";
export type {
  Confidence,
  Extraction,
  Graph,
  GraphEdge,
  GraphMeta,
  GraphNode,
  NodeKind,
} from "./graph/types.js";
export {
  cExtractor,
  cppExtractor,
  csharpExtractor,
  dartExtractor,
  extractorFor,
  goExtractor,
  htmlExtractor,
  javaExtractor,
  javascriptExtractor,
  jsonExtractor,
  kotlinExtractor,
  phpExtractor,
  pythonExtractor,
  rubyExtractor,
  rustExtractor,
  swiftExtractor,
  tomlExtractor,
  tsxExtractor,
  typescriptExtractor,
} from "./graph/extract/index.js";
export type { Extractor, ExtractorContext } from "./graph/extract/types.js";
export { buildAndSaveGraph, buildGraph } from "./graph/build.js";
export type { BuildOptions, BuildProgress, GraphBuildSummary } from "./graph/build.js";
export { updateGraphForFiles } from "./graph/update.js";
export { findStaleGraphFiles, refreshGraph } from "./graph/refresh.js";
export type { UpdateSummary } from "./graph/update.js";
export {
  diffSnapshots,
  snapshotFiles,
  trackedGraphFiles,
} from "./graph/fs-snapshot.js";
export {
  blastRadius,
  callersOf,
  calleesOf,
  godNodes,
  impactOf,
  neighborsOf,
  renderRepoMap,
  resolveNodes,
  summarize,
  topModules,
} from "./graph/query.js";
export {
  discoverProjectAliases,
  resolveCrossFileSymbols,
  resolveInternalImportsWithAliases,
} from "./graph/resolve.js";
export type { ProjectAliases } from "./graph/resolve.js";
export { createGraphMcpServer, startGraphMcpServer } from "./graph/mcp-server.js";
export type { BlastRadius, Dependent } from "./graph/query.js";
export type { GraphImpact, GraphOverview, Neighbor, RankedNode } from "./graph/query.js";
export { estimateTokenCost } from "./usage-cost.js";
export type { TokenCostEstimate, TokenCostRates } from "./usage-cost.js";
export { renderGraphHtml } from "./graph/view.js";
export {
  GraphContextEnricher,
  extractMentionCandidates,
  matchMentions,
  renderGraphContext,
} from "./graph/enrich.js";
export type { MentionCandidate } from "./graph/enrich.js";
export {
  GRAPH_DIR,
  GRAPH_FILE,
  edgesFrom,
  edgesTo,
  findNodesByLabel,
  getNode,
  graphDirPath,
  graphFilePath,
  loadGraph,
  nodesInFile,
  saveGraph,
  tryLoadGraph,
} from "./graph/store.js";

// Skills on the knowledge graph.
export {
  normalizeSkillName,
  parseSkillFile,
  SkillFrontmatterSchema,
} from "./skills/skill-file.js";
export type { SkillFile, SkillFrontmatter } from "./skills/skill-file.js";
export {
  SKILL_GRAPH_FORMAT_VERSION,
  SKILL_NODE_KINDS,
  SKILL_RELATIONS,
  emptySkillGraph,
  keywordNodeId,
  parseSkillGraph,
  skillNodeId,
  validateSkillGraph,
} from "./skills/types.js";
export type {
  SkillAttrs,
  SkillEdge,
  SkillGraph,
  SkillGraphMeta,
  SkillNode,
  SkillNodeKind,
  SkillRelation,
} from "./skills/types.js";
export {
  SKILL_FILE_NAME,
  SKILL_FILE_NAMES,
  buildSkillGraph,
  findSkillFile,
  discoverSkills,
  hasInstalledSkills,
  loadDisabledSet,
  loadSkillGraph,
  rebuildSkillGraph,
  saveDisabledSet,
  saveSkillGraph,
  skillDirPath,
  skillFilePath,
  skillGraphFilePath,
  skillsRootDir,
  tryLoadSkillGraph,
} from "./skills/graph.js";
export type { DiscoveredSkill } from "./skills/graph.js";
export {
  globalSkillRoots,
  listAvailableSkills,
  projectSkillRoots,
  usableSkills,
} from "./skills/available.js";
export type { AvailableSkill, SkillOrigin } from "./skills/available.js";
export {
  expandHomePath,
  installSkillFromPath,
  setSkillEnabled,
  toggleSkillEnabled,
  uninstallSkill,
} from "./skills/install.js";
export type { InstallResult } from "./skills/install.js";
export {
  findSkillDirs,
  gitClone,
  installSkillFromSource,
  parseSkillSource,
} from "./skills/source.js";
export type {
  InstallFromSourceOptions,
  SkillSource,
  SkillSourceCandidate,
  SkillSourceCloner,
  SkillSourceOptions,
} from "./skills/source.js";
export {
  CatalogSkillSchema,
  SkillCatalog,
  installCatalogSkill,
} from "./skills/catalog.js";
export type { CatalogSkill } from "./skills/catalog.js";
export { STARTER_SKILLS, seedStarterSkills } from "./skills/starter.js";
export type { StarterSkill } from "./skills/starter.js";
export {
  discoverMarkdownCommands,
  expandMarkdownCommand,
  globalCommandRoots,
  projectCommandRoots,
  splitArguments,
} from "./commands/markdown.js";
export type { MarkdownCommand, MarkdownCommandOptions } from "./commands/markdown.js";
export {
  ACTIVATION_BUDGET,
  matchSkills,
  renderSkillInjection,
} from "./skills/matcher.js";
export type { SkillActivation } from "./skills/matcher.js";
export { SkillActivator } from "./skills/activator.js";

// Configuration.
export {
  credentialsFromEnv,
  DEFAULT_SYSTEM_PROMPT,
  resolveConfig,
  trustedProjectSettings,
  resolveCredentials,
} from "./config/config.js";
export type { CliOverrides, ResolvedConfig } from "./config/config.js";
export { loadProjectConfig, ProjectConfigSchema } from "./config/project.js";
export type { ProjectConfig } from "./config/project.js";

// Prompt assembly — composed from the section files in ./prompts.
export {
  buildSystemPrompt,
  buildSystemPromptFromContext,
  buildSummarizationPrompt,
  renderEnvironment,
  resolveSections,
  defineSection,
  SYSTEM_PROMPT_SECTIONS,
  IDENTITY_PROMPT,
  AGENCY_PROMPT,
  TOOL_USE_PROMPT,
  ENVIRONMENT_PROMPT_TEMPLATE,
  SUMMARIZATION_PROMPT,
} from "./prompts/index.js";
export type { EnvironmentInfo, PromptContext, PromptSection } from "./prompts/index.js";

// Persistent config store.
export { luckyHomeDir } from "./config/paths.js";
export {
  DEFAULT_REASONING_EFFORT,
  DEFAULT_THINKING_ENABLED,
  configFilePath,
  getReasoningEffort,
  getThinkingEnabled,
  loadStoredConfig,
  saveProviderSetup,
  saveReasoningEffort,
  saveThinkingEnabled,
  saveStoredConfig,
} from "./config/store.js";
export type {
  AutoUpdatePolicy,
  InstalledUpdate,
  ProjectRecord,
  StoredConfig,
} from "./config/store.js";

// Self-update machinery.
export { compareVersions, versionLabel } from "./update/versions.js";
export {
  getAutoUpdatePolicy,
  withAutoUpdatePolicy,
  withInstalledUpdate,
} from "./update/policy.js";
export {
  assetName,
  buildAssetUrls,
  canSelfUpdate,
  cleanupStaleBinary,
  detectSelfUpdate,
  downloadVerified,
  isCompiledBinary,
  isDirWritable,
  parseSha256Sums,
  resolvePlatform,
  swapInPlace,
} from "./update/self-replace.js";
export type {
  AssetUrls,
  DownloadDeps,
  LuckyArch,
  LuckyOs,
  SelfUpdateCapability,
} from "./update/self-replace.js";
export {
  getProjectRecord,
  isProjectTrusted,
  needsTrustPrompt,
  projectKey,
  projectNeedsTrustPrompt,
  recordGraphBuilt,
  recordProjectTrust,
  withGraphBuilt,
  withProjectTrust,
} from "./config/project-trust.js";

// Persistent chat sessions.
export {
  createSessionId,
  deleteSession,
  deriveTitle,
  forkSession,
  isValidSessionId,
  latestSession,
  listSessions,
  loadSession,
  RESUME_CACHE_WINDOW_MS,
  resumeCacheHints,
  saveSession,
  sessionFilePath,
  sessionsDirPath,
} from "./session/store.js";
export type {
  ForkSessionOptions,
  ResumeCacheHints,
  Session,
  SessionFilter,
  SessionMeta,
} from "./session/store.js";

export {
  startOAuthFlow,
  startAntigravityOAuthFlow,
  refreshAccessToken,
  refreshAntigravityAccessToken,
  openBrowser,
} from "./providers/impl/gemini/GoogleAuthHelper.js";

// MCP domain types.
export {
  fromMcpJsonEntry,
  loadProjectMcpJson,
  MCP_ADD_JSON_USAGE,
  MCP_ADD_USAGE,
  normalizeMcpServers,
  parseMcpAddArgs,
  parseMcpAddJsonArgs,
  parseMcpJsonServer,
  PROJECT_MCP_FILE,
  withMcpServer,
  withoutMcpServer,
} from "./mcp/config.js";
export type { McpAddJsonArgs } from "./mcp/config.js";
export {
  expandEnvString,
  expandMcpServerConfig,
  expandMcpServers,
} from "./mcp/expand.js";
export {
  claudeDesktopConfigPath,
  collectImportableServers,
  readClaudeDesktopMcp,
  readClaudeProjectMcp,
  readClaudeUserMcp,
  readCursorMcp,
  readCursorProjectMcp,
} from "./mcp/import.js";
export { planMcpImport } from "./mcp/import.js";
export type {
  CollectImportOptions,
  ImportableMcpServer,
  McpImportPlan,
  McpImportOrigin,
  McpImportSource,
} from "./mcp/import.js";
export {
  adaptMcpTool,
  makeMcpToolName,
  uniqueMcpToolName,
} from "./mcp/tool-adapter.js";
export { McpLocalClient } from "./mcp/local-client.js";
export { McpRemoteClient } from "./mcp/remote-client.js";
export { MAX_FRAME_BYTES, McpUnixClient, UnixClientTransport, frameJson } from "./mcp/unix-client.js";
export type { McpUnixClientOptions } from "./mcp/unix-client.js";
export type { McpClient } from "./mcp/client.js";
export { DEFAULT_MCP_CONTENT_CHARS, McpManager } from "./mcp/manager.js";
export type { McpManagerOptions } from "./mcp/manager.js";
export { McpOAuthProvider, nonInteractiveMcpOAuthProvider } from "./mcp/oauth-provider.js";
export type { McpOAuthProviderOptions } from "./mcp/oauth-provider.js";
export { startOAuthCallbackServer } from "./mcp/oauth-callback.js";
export type { OAuthCallbackResult, OAuthCallbackServer } from "./mcp/oauth-callback.js";
export { authorizeMcpServer } from "./mcp/oauth-flow.js";
export type { AuthorizeMcpResult, AuthorizeMcpServerOptions } from "./mcp/oauth-flow.js";
export {
  clearMcpAuthEntry,
  getMcpAuthEntry,
  loadMcpAuthStore,
  mcpAuthFilePath,
  saveMcpAuthStore,
  updateMcpAuthEntry,
} from "./mcp/auth-store.js";
export type { McpAuthEntry, McpAuthStore } from "./mcp/auth-store.js";
export {
  isMcpServerConfig,
  mcpServerTarget,
} from "./mcp/types.js";
export type {
  McpConnectionStatus,
  McpLocalServerConfig,
  McpPromptDescriptor,
  McpRemoteServerConfig,
  McpResourceDescriptor,
  McpServerConfig,
  McpToolDescriptor,
  McpUnixServerConfig,
} from "./mcp/types.js";

export {
  browserBridgeDir,
  browserBridgeSocketPath,
  discoverBrowserBridge,
  listBrowserBridgeSockets,
  pidAlive,
} from "./browser-bridge.js";
export type { DiscoverBrowserBridgeOptions } from "./browser-bridge.js";

// MCP catalog.
export { OfficialMcpRegistryCatalog } from "./mcp-catalog/official.js";
export {
  CachedMcpCatalog,
  catalogCacheFilePath,
  isEntryFresh,
  loadCatalogCache,
  saveCatalogCache,
} from "./mcp-catalog/cache.js";
export type {
  CachedCatalogEntry,
  McpCatalogCacheData,
  McpCatalogSource,
} from "./mcp-catalog/cache.js";
export {
  catalogDetailToPreset,
  presetToStoredMcpConfig,
} from "./mcp-catalog/presets.js";
export type {
  CatalogPackage,
  CatalogRemote,
  CatalogSearchResult,
  CatalogServerDetail,
  CatalogServerSummary,
  LuckyMcpPreset,
} from "./mcp-catalog/types.js";
