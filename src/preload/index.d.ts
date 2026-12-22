import { ElectronAPI } from '@electron-toolkit/preload'
import type {
  MissingFolder,
  CloseCandidate,
  BranchChanges,
  TicketRepo,
  ChangedFile,
  DevServer,
  ExplainFile,
  ReviewDoc,
  JiraTransition,
  ServerProfile,
  ServerSpec,
  TicketDetail,
  MyMrs,
  MrFile,
  MyTasks,
  QuickAction,
  Project,
  Session,
  SessionDetail,
  InboxItem,
  TerminalMode,
  TaskMeta,
  UsageResult,
  VscodeProfile,
  WorktreeRow,
  WorktreeEntry,
  WorktreeStatus
} from '../renderer/src/types'
import type {
  CommitHit,
  Freshness,
  HistoryQuery,
  HistorySince,
  LineContainment,
  RepoInfo,
  SearchResult,
  TicketRepoSummary
} from '../renderer/src/types'
import type { DayResult } from '../main/insights/timesheet'
import type { Routine, NewRoutine } from '../main/orchestrator/routines'
import type { SysStats } from '../main/core/sysstats'

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      onSessions: (cb: (s: Session[]) => void) => void
      onTasks: (cb: (t: Record<string, TaskMeta>) => void) => void
      openTaskFolder: (ticket: string) => void
      openMr: (ticket: string) => void
      setTaskWatched: (ticket: string, on: boolean) => void
      setTaskFinished: (ticket: string, on: boolean) => void
      onRestoreState: (cb: (r: { count: number }) => void) => void
      restoreSessions: () => void
      dismissRestore: () => void
      onCloseCandidates: (cb: (list: CloseCandidate[]) => void) => void
      closeSessions: (ids: string[]) => Promise<string[]>
      onWorktrees: (cb: (rows: WorktreeRow[]) => void) => void
      checkWorktree: (path: string) => Promise<{ branch: string; isDirty: boolean; unpushed: number; liveSessions: number }>
      deleteWorktree: (path: string, branch: string) => Promise<{ error: string | null; notice: string | null }>
      openWorktree: (path: string) => void
      listWorktrees: () => Promise<WorktreeEntry[]>
      worktreeStatus: (path: string) => Promise<WorktreeStatus>
      onMyTasks: (cb: (result: MyTasks) => void) => void
      getMyTasks: () => MyTasks
      isChangesReady: () => boolean
      onChangesReady: (cb: () => void) => void
      getSysStats: () => SysStats | null
      onSysStats: (cb: (stats: SysStats) => void) => () => void
      startTask: (
        key: string,
        title: string,
        repo: string,
        mode: 'vscode' | 'background'
      ) => Promise<{ error: string | null; sessionId?: string }>
      startFreeSession: (folder: string, prompt: string, name: string) => Promise<{ error: string | null; sessionId?: string }>
      listRoutines: () => Promise<{ error: string | null; routines: Routine[] }>
      createRoutine: (routine: NewRoutine) => Promise<{ error: string | null; sessionId?: string }>
      setRoutineEnabled: (id: string, isEnabled: boolean) => Promise<{ error: string | null; sessionId?: string }>
      openTaskCode: (key: string) => void
      openTaskClaude: (key: string, termId: string, cols: number, rows: number) => Promise<{ error: string | null }>
      getTaskRepos: () => { roots: { path: string; name: string }[]; byTicket: Record<string, string>; hintByTicket: Record<string, string> }
      pickRepo: () => Promise<{ repo: { path: string; name: string } | null; error: string | null }>
      getVscodeLayout: () => VscodeProfile[]
      applyVscodeLayout: () => VscodeProfile[]
      openSession: (s: Session) => void
      openTicket: (code: string) => void
      copyText: (text: string) => void
      readClipboard: () => string
      setWatched: (id: string, on: boolean) => void
      setName: (id: string, name: string | null) => void
      removeSession: (id: string, label: string) => void
      getVersion: () => string
      getDiagnostics: () => string
      onClaudeStatus: (cb: (s: { claude: boolean; editor: boolean }) => void) => void
      onUsage: (cb: (u: UsageResult) => void) => void
      getUsage: () => UsageResult | null
      getSettings: () => {
        jiraBase: string
        jiraToken: string
        jiraDoneStatuses: string
        alwaysOnTop: boolean
        clickAction: string
        launchOnStartup: boolean
        ticketPrefixes: string
        isDockReserving: boolean
        isDockOnTop: boolean
        taskJql: string
        startPrompt: string
    quickActions: QuickAction[]
    gitlabBase: string
    gitlabToken: string
    mrProjects: string
    startView: 'ask' | 'sidebar' | 'dashboard'
    mrMention: string
    orchestratorMaxParallel: number
    orchestratorBots: string
    timesheetHours: number
        isSleepEnabled: boolean
        sleepAfterHours: number
        projects: Project[]
      }
      setSettings: (patch: {
        jiraBase?: string
        jiraToken?: string
        jiraDoneStatuses?: string
        alwaysOnTop?: boolean
        clickAction?: string
        launchOnStartup?: boolean
        ticketPrefixes?: string
        isDockReserving?: boolean
        isDockOnTop?: boolean
        taskJql?: string
        startPrompt?: string
    quickActions?: QuickAction[]
    gitlabBase?: string
    gitlabToken?: string
    mrProjects?: string
    startView?: 'ask' | 'sidebar' | 'dashboard'
    mrMention?: string
    orchestratorMaxParallel?: number
    orchestratorBots?: string
        isSleepEnabled?: boolean
        sleepAfterHours?: number
        projects?: Project[]
      }) => void
      setFinished: (id: string, on: boolean) => void
      syncJira: () => Promise<void>
      listBranchTickets: (projectPath: string) => Promise<{ ticket: string; branch: string }[]>
      verifyTicket: (
        input: string
      ) => Promise<{ configured: boolean; status: string | null; code: string | null }>
      setTicket: (id: string, value: string | null) => void
      pinSideRun: (id: string, key: string) => Promise<{ error: string | null }>
      onOpenTicketPicker: (cb: (s: Session) => void) => void
      sessionMenu: (s: Session) => void
      switchAccount: () => void
      minimizeWindow: () => void
      onResumeFailed: (cb: (info: { label: string; command: string }) => void) => void
      installHooks: () => { ok: boolean; error?: string }
      onFocusSession: (cb: (target: { ticket: string | null; sessionId: string; isTakeOver?: boolean }) => void) => void
      onPlayAlert: (cb: () => void) => void
      toggleDock: () => void
      getDockState: () => { isDocked: boolean; edge: 'left' | 'right' }
      onDockState: (cb: (s: { isDocked: boolean; edge: 'left' | 'right' }) => void) => void
      onMenuState: (cb: (open: boolean) => void) => void
      terminalMode: (id: string) => Promise<TerminalMode>
      openTerminal: (id: string, cols: number, rows: number) => Promise<{ error: string | null; missingFolder?: MissingFolder }>
      restoreWorktree: (id: string) => Promise<{ error: string | null }>
      writeTerminal: (id: string, data: string) => void
      resizeTerminal: (id: string, cols: number, rows: number) => void
      closeTerminal: (id: string) => void
      markTerminalSeen: (id: string) => void
      sendPrompt: (id: string, text: string) => Promise<{ error: string | null }>
      stopTurn: (id: string) => void
      closeSession: (id: string) => Promise<{ error: string | null }>
      sleepSession: (id: string) => Promise<{ error: string | null }>
      takeOverInteractive: (id: string, cols: number, rows: number) => Promise<{ error: string | null }>
      takeOver: (id: string, cols: number, rows: number) => Promise<{ error: string | null }>
      openInVscode: (id: string) => Promise<void>
      getSessionDetail: (id: string) => Promise<SessionDetail>
      getInboxItem: (id: string) => Promise<InboxItem | null>
      answerInbox: (id: string, toolUseId: string, key: string) => Promise<{ error: string | null }>
      dismissInbox: (id: string) => void
      getTicketReadiness: (key: string, cwd: string | null) => Promise<{ handoffAt: number | null; lastCommitAt: number | null }>
      getPromptHistory: () => Promise<import('../renderer/src/types').PromptEntry[]>
      getTaskFiles: (ticket: string) => Promise<{ name: string; kind: 'video' | 'image' }[] | null>
      getTaskDocs: (ticket: string) => Promise<{ name: string; text: string }[] | null>
      openTaskFile: (ticket: string, name: string) => void
      setViewingSession: (id: string | null) => void
      onInboxNext: (cb: () => void) => void
      isJumpKeyReady: () => boolean
      getTicketDescription: (key: string) => Promise<string | null>
      copyResume: (id: string) => void
      postJiraComment: (key: string, body: string) => Promise<{ error: string | null }>
      onPtyData: (cb: (id: string, chunk: string) => void) => () => void
      onPtyRekey: (cb: (from: string, to: string) => void) => () => void
      onPtyExit: (cb: (id: string, code: number) => void) => () => void
      onPtyDetached: (cb: (id: string) => void) => () => void
      onPtyStopped: (cb: (id: string) => void) => () => void
      onPtyAttached: (cb: (id: string, cols: number, rows: number) => void) => () => void
      openDashboard: () => void
      showSidebar: () => void
      launchView: (view: 'sidebar' | 'dashboard', isRemembered: boolean) => void
      startServer: (
        key: string,
        cwd: string,
        spec: ServerSpec,
        port: number | null,
        cols: number,
        rows: number
      ) => Promise<{ error: string | null; port?: number }>
      stopServer: (key: string) => void
      writeServer: (key: string, data: string) => void
      resizeServer: (key: string, cols: number, rows: number) => void
      markActivity: (ticket: string | null) => void
      setTimesheetHours: (hours: number) => void
      getTimesheetDay: (day: string, isForced?: boolean) => Promise<DayResult>
      getServers: () => DevServer[]
      getServerLog: (key: string) => string
      getServerProfile: (cwd: string, kind?: ServerProfile['kind']) => ServerProfile
      listFiles: (cwd: string) => Promise<string[]>
      searchCode: (cwd: string, query: string, scope: string, isWord: boolean) => Promise<{ path: string; line: number; text: string }[]>
      listChanges: (cwd: string) => Promise<ChangedFile[]>
      listBranchChanges: (cwd: string) => Promise<BranchChanges>
      listTicketRepos: (ticket: string, sessionIds: string[]) => Promise<TicketRepo[]>
      changeTicketRepo: (ticket: string, path: string, action: 'remove' | 'hide' | 'unhide') => Promise<void>
      addTicketRepo: (ticket: string) => Promise<boolean>
      listHiddenTicketRepos: (ticket: string) => Promise<string[]>
      getExplainDoc: (key: string) => Promise<ExplainFile | null>
      listRefChanges: (cwd: string, source: string, target: string, isPushedOnly?: boolean) => Promise<BranchChanges>
      readRefFile: (cwd: string, source: string, target: string, rel: string, isBase: boolean) => Promise<string | null>
      listRefFiles: (cwd: string, source: string) => Promise<string[]>
      listCommitChanges: (cwd: string, sha: string) => Promise<BranchChanges>
      readCommitFile: (
        cwd: string,
        sha: string,
        rel: string,
        isBase: boolean
      ) => Promise<string | null>
      listCommitFiles: (cwd: string, sha: string) => Promise<string[]>
      historyRepos: () => Promise<RepoInfo[]>
      searchHistory: (query: HistoryQuery) => Promise<SearchResult>
      historyAuthors: (since: HistorySince) => Promise<{ name: string; email: string }[]>
      historyContainment: (repo: string, sha: string, isDeep: boolean) => Promise<LineContainment[]>
      historyCommitBody: (repo: string, sha: string) => Promise<string>
      historyTicketSummary: (hits: CommitHit[], key: string) => Promise<TicketRepoSummary[]>
      historyFreshness: () => Promise<Freshness[]>
      historyFetch: (isForced: boolean) => Promise<Freshness[]>
      getAgentTree: () => Promise<import('../renderer/src/types').AgentGroup[]>
      getAgentRun: (sessionId: string, agentId: string) => Promise<import('../renderer/src/types').AgentStep[]>
      getSessionSteps: (id: string) => Promise<import('../renderer/src/types').SessionSteps>
      takeOverPrint: (id: string, how: 'wait' | 'now') => Promise<{ error: string | null }>
      cancelPrintTakeOver: (id: string) => void
      isPrintTakeOverPending: (id: string) => Promise<boolean>
      consumePrintTakeOver: (id: string) => Promise<boolean>
      onPrintTakeOverDue: (cb: (id: string) => void) => void
      startExplain: (key: string, cwd: string, sourceSessionId: string | null) => Promise<{ error: string | null; sessionId?: string }>
      startReviewParts: (key: string, cwd: string, mr: { iid: number; source: string; target: string } | null) => Promise<{ error: string | null; sessionId?: string }>
      getReviewDoc: (key: string) => Promise<(ReviewDoc & { updatedAt: number }) | null>
      openExplainMd: (key: string) => void
      readExplainMd: (key: string) => Promise<string | null>
      readFile: (cwd: string, rel: string) => Promise<{ text: string | null; error: string | null }>
      readHeadFile: (cwd: string, rel: string, isLastCommit?: boolean) => Promise<string>
      writeFile: (cwd: string, rel: string, text: string) => Promise<{ error: string | null }>
      getTicketDetail: (key: string) => Promise<TicketDetail | null>
      openInChrome: (url: string, key?: string) => void
      getTransitions: (key: string) => Promise<JiraTransition[] | null>
      transitionTicket: (key: string, id: string) => Promise<{ error: string | null }>
      onServers: (cb: (list: DevServer[]) => void) => void
      onServerData: (cb: (key: string, chunk: string) => void) => () => void
      getServerRequests: () => string[]
      onServerRequests: (cb: (keys: string[]) => void) => void
      answerServerRequest: (key: string, isStart: boolean) => void
      getMyMrs: () => MyMrs
      onMyMrs: (cb: (mrs: MyMrs) => void) => void
      getMrFiles: (key: string) => Promise<MrFile[] | null>
      getMrStatus: (key: string) => Promise<import('../renderer/src/types').MrStatus>
      getMrRepo: (key: string) => Promise<string | null>
      getMrBlob: (projectPath: string, ref: string, path: string) => Promise<string | null>
      signInGitlab: () => Promise<boolean>
      getMrExplanations: (key: string) => Promise<Record<string, string>>
      getTicketMr: (ticket: string) => Promise<import('../renderer/src/types').TicketMr | null>
      checkRelease: (tickets: { key: string; summary: string; status: string }[]) => Promise<import('../renderer/src/types').ReleaseRow[]>
      runRelease: (keys: string[]) => Promise<import('../renderer/src/types').ReleaseResult[]>
      mrReview: (key: string, action: import('../renderer/src/types').MrReviewAction) => Promise<{ error: string | null; isCancelled: boolean }>
      mrCommentable: (key: string, folder: string | null, isReadOnly: boolean, path: string | null) => Promise<import('../renderer/src/types').MrCommentable>
      refreshLists: () => Promise<boolean>
      getLocalHosts: () => Promise<import('../renderer/src/types').LocalHost[]>
      getCatalog: () => Promise<import('../renderer/src/types').CatalogGroup[]>
      readCatalogItem: (path: string) => Promise<import('../renderer/src/types').CatalogRead | null>
      openCatalogFolder: (path: string) => void
      getInsightsReport: () => Promise<import('../renderer/src/types').InsightsReport>
      getFlow: (keys: string[]) => Promise<import('../renderer/src/types').FlowState>
      openFlowSkill: () => void
      runInsightsNow: () => Promise<{ error: string | null }>
      applyInsightsProposal: (id: string) => Promise<{ error: string | null }>
      dismissInsightsProposal: (id: string) => Promise<{ error: string | null }>
      testInsightsProposal: (id: string) => Promise<{ error: string | null; sessionId?: string }>
      onInsightsChanged: (cb: () => void) => () => void
      closeChrome: (key: string | null) => Promise<{ error: string | null }>
      startTicketServer: (key: string, cwd: string | null) => Promise<{ error?: string; url?: string }>
      getMrBranchFolder: (key: string) => Promise<{ repo: string | null; folder: string | null }>
      getMrVersionDiff: (key: string, diffId: number, startSha: string, path: string | null) => Promise<import('../renderer/src/types').MrVersionDiff>
      runMrAction: (
        key: string,
        action: 'approve' | 'unapprove' | 'merge' | 'rebase',
        options?: { isSquash: boolean; isSourceRemoved: boolean }
      ) => Promise<{ error: string | null; isCancelled: boolean; notice?: string | null }>
      postMrReply: (key: string, discussionId: string, body: string) => Promise<{ error: string | null; isCancelled: boolean }>
      postMrComment: (key: string, body: string) => Promise<{ error: string | null; isCancelled: boolean }>
      startReview: (key: string) => Promise<{ error: string | null; sessionId?: string }>
      startAddress: (key: string) => Promise<{ error: string | null; sessionId?: string }>
      markMrSeen: (key: string) => void
      startJobs: (jobs: import('../main/orchestrator/orchestrator').JobRequest[]) => Promise<{ error: string | null }>
      setJobAutonomy: (id: string, autonomy: import('../main/orchestrator/orchestrator').Autonomy) => Promise<void>
      removeJob: (id: string) => Promise<void>
      adoptSession: (sessionId: string) => Promise<{ error: string | null }>
      setSessionAutonomy: (sessionId: string, choice: import('../main/orchestrator/orchestrator').AutonomyChoice) => Promise<{ error: string | null }>
      openDispatcher: () => Promise<{ error: string | null; sessionId?: string }>
      setCoordinatorOn: (isOn: boolean) => Promise<{ error: string | null }>
      getOrchestrator: () => Promise<import('../main/orchestrator/orchestrator').OrchestratorState>
      onOrchestrator: (cb: (state: import('../main/orchestrator/orchestrator').OrchestratorState) => void) => () => void
      setAllProjects: (isAll: boolean) => void
      getStarred: () => string[]
      setStarred: (key: string, isOn: boolean) => void
      onStarred: (cb: (keys: string[]) => void) => void
      setFullScreen: (isOn: boolean) => void
      homeDir: string
    }
  }
}
