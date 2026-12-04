import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnalysisReport,
  AnalysisRequest,
  Evidence,
  VerificationPlan,
} from './types/analysis';
import {
  ConnectedRepository,
  HealthResponse,
  InvestigationRecord,
  PullDetail,
  PullSummary,
} from './types/repository';
import {
  disconnectRepository,
  fetchAnalysis,
  fetchHealth,
  fetchInvestigations,
  fetchPullRequestDetail,
  fetchPullRequests,
  fetchRepositories,
  getExportUrl,
  HOSTED_WORKSPACE,
  submitAnalysis,
  submitComparison,
  submitPRAnalysis,
  submitVerification,
} from './api/client';
import {
  getSelectedRepoId,
  isDevAdapterEnabled,
  saveSelectedRepoId,
  setDevAdapterEnabled,
} from './api/storage';

import { AppView, Sidebar } from './components/navigation/Sidebar';
import { ConnectRepositoryModal } from './components/repository/ConnectRepositoryModal';
import { PullRequestInbox } from './components/inbox/PullRequestInbox';
import { PullRequestDetails } from './components/investigation/PullRequestDetails';
import { ManualInvestigation } from './components/investigation/ManualInvestigation';
import { InvestigationProgress } from './components/investigation/InvestigationProgress';
import { ClaimsList } from './components/investigation/ClaimsList';
import { EvidenceDrawer } from './components/evidence/EvidenceDrawer';
import { ReproductionForm } from './components/verification/ReproductionForm';
import { ExecutionResults } from './components/verification/ExecutionResults';
import { ComparisonView } from './components/verification/ComparisonView';
import { InvestigationHistory } from './components/history/InvestigationHistory';
import { SettingsModal } from './components/settings/SettingsModal';
import {
  IconArrowLeft,
  IconDownload,
  IconFileCode,
} from './components/common/Icons';

export default function App() {
  // Navigation & Repositories State
  const [connectedRepos, setConnectedRepos] = useState<ConnectedRepository[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(() =>
    getSelectedRepoId(),
  );
  const [reposLoading, setReposLoading] = useState(true);
  const [currentView, setCurrentView] = useState<AppView>('inbox');

  // Pull Requests State
  const [pullRequests, setPullRequests] = useState<PullSummary[]>([]);
  const [prPage, setPrPage] = useState(1);
  const [hasMorePRs, setHasMorePRs] = useState(false);
  const pullListRequest = useRef(0);
  const [selectedPR, setSelectedPR] = useState<PullDetail | null>(null);
  const [prLoading, setPrLoading] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  // Investigation History State
  const [investigations, setInvestigations] = useState<InvestigationRecord[]>([]);

  // Active Analysis State
  const [currentAnalysis, setCurrentAnalysis] = useState<AnalysisReport | null>(
    null,
  );
  const [isSubmittingAnalysis, setIsSubmittingAnalysis] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const pollingTimerRef = useRef<number | null>(null);

  // Evidence Drawer State
  const [selectedEvidence, setSelectedEvidence] = useState<Evidence | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Modals
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Backend Health and Dev Mode
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [isDevMode, setIsDevMode] = useState<boolean>(() =>
    !HOSTED_WORKSPACE && isDevAdapterEnabled(),
  );

  // Selected Repository Object
  const selectedRepository =
    connectedRepos.find((r) => r.id === selectedRepoId) ||
    connectedRepos[0] ||
    null;

  // Check backend health on mount
  const checkHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
    } catch {
      setHealth(null);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  // Load connected repositories from backend on mount
  const loadRepositories = useCallback(async () => {
    setReposLoading(true);
    try {
      const repos = await fetchRepositories();
      setConnectedRepos(repos);
    } catch {
      // Backend may be offline; start with empty list
      setConnectedRepos([]);
    } finally {
      setReposLoading(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
    loadRepositories();
  }, [checkHealth, loadRepositories]);

  // Load PRs when repository changes
  const loadPullRequests = useCallback(async (repo: ConnectedRepository, page = 1) => {
    const requestId = ++pullListRequest.current;
    setPrLoading(true);
    setPrError(null);
    try {
      const res = await fetchPullRequests(repo.id, page);
      const history = await fetchInvestigations(repo.id).catch(() => []);
      if (requestId !== pullListRequest.current) return;
      setPrPage(res.page);
      setHasMorePRs(res.has_more);
      setPullRequests(res.items.map((pr) => {
        const latest = history.find((item) => item.context.pr_number === pr.number);
        return {
          ...pr,
          latest_analysis_id: latest?.id,
          latest_analysis_stage: latest?.stage,
          is_outdated: Boolean(latest && latest.context.head_sha !== pr.head_sha),
        };
      }));
      setLastRefreshed(new Date(res.refreshed_at));
    } catch (err: unknown) {
      if (requestId === pullListRequest.current) setPrError(err instanceof Error ? err.message : String(err));
    } finally {
      if (requestId === pullListRequest.current) setPrLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedRepository) {
      loadPullRequests(selectedRepository);
    } else {
      ++pullListRequest.current;
      setPullRequests([]);
    }
  }, [selectedRepository, loadPullRequests]);

  // Load investigation history when switching to history view
  const loadInvestigations = useCallback(async (repoId?: number) => {
    try {
      const items = await fetchInvestigations(repoId);
      setInvestigations(items);
    } catch {
      setInvestigations([]);
    }
  }, []);

  useEffect(() => {
    if (currentView === 'history') {
      loadInvestigations(selectedRepository?.id);
    }
  }, [currentView, selectedRepository, loadInvestigations]);

  // Polling management for active analysis
  const stopPolling = useCallback(() => {
    if (pollingTimerRef.current !== null) {
      window.clearInterval(pollingTimerRef.current);
      pollingTimerRef.current = null;
    }
    setIsPolling(false);
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, [stopPolling]);

  const pollAnalysis = useCallback(
    async (id: string) => {
      try {
        const report = await fetchAnalysis(id);
        setCurrentAnalysis(report);
        setPollCount((prev) => prev + 1);

        // Terminal stages check
        if (report.stage === 'complete' || report.stage === 'error') {
          stopPolling();
        }
      } catch {
        stopPolling();
      }
    },
    [stopPolling],
  );

  const startPolling = useCallback(
    (id: string) => {
      stopPolling();
      setIsPolling(true);
      setPollCount(1);
      // Immediate initial fetch
      pollAnalysis(id);
      // Recurring poll every 2.5 seconds
      pollingTimerRef.current = window.setInterval(() => {
        pollAnalysis(id);
      }, 2500);
    },
    [pollAnalysis, stopPolling],
  );

  // Submit PR analysis — backend resolves merge base and pinned revisions
  const handleStartPRAnalysis = async (prNumber: number) => {
    if (!selectedRepository) return;
    setIsSubmittingAnalysis(true);
    try {
      const accepted = await submitPRAnalysis(selectedRepository.id, prNumber);

      // Build a minimal queued report to render progress immediately
      const pr = selectedPR;
      const initialReport: AnalysisReport = {
        schema_version: '1.0',
        id: accepted.id,
        repository: selectedRepository.url,
        revision: pr?.base_sha || '',
        comparison_revision: pr?.head_sha || undefined,
        model: health?.model || 'qwen3:8b',
        stage: 'queued',
        claims: [],
        evidence: [],
        findings: [],
        executions: [],
        approved_tests: [],
        comparisons: [],
        errors: [],
      };

      setCurrentAnalysis(accepted.report ?? initialReport);
      setCurrentView('investigation');
      if (!accepted.report) startPolling(accepted.id);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmittingAnalysis(false);
    }
  };

  // Submit manual analysis — caller provides full request
  const handleStartManualAnalysis = async (request: AnalysisRequest) => {
    setIsSubmittingAnalysis(true);
    try {
      const accepted = await submitAnalysis(request);

      const initialReport: AnalysisReport = {
        schema_version: '1.0',
        id: accepted.id,
        repository: request.repository,
        revision: request.revision,
        comparison_revision: request.comparison_revision,
        model: health?.model || 'qwen3:8b',
        stage: 'queued',
        claims: [],
        evidence: [],
        findings: [],
        executions: [],
        approved_tests: [],
        comparisons: [],
        errors: [],
      };

      setCurrentAnalysis(accepted.report ?? initialReport);
      setCurrentView('investigation');
      if (!accepted.report) startPolling(accepted.id);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmittingAnalysis(false);
    }
  };

  // Select PR from Inbox — fetch full detail from backend
  const handleSelectPR = async (pr: PullSummary) => {
    if (!selectedRepository) return;
    setPrLoading(true);
    try {
      const detail = await fetchPullRequestDetail(selectedRepository.id, pr.number);
      setSelectedPR(detail);
      setCurrentView('pr_detail');
    } catch (err: unknown) {
      setPrError(err instanceof Error ? err.message : String(err));
    } finally {
      setPrLoading(false);
    }
  };

  // Reopen existing analysis by ID
  const handleReopenAnalysis = async (analysisId: string) => {
    try {
      const report = await fetchAnalysis(analysisId);
      setCurrentAnalysis(report);
      setCurrentView('investigation');
      if (report.stage !== 'complete' && report.stage !== 'error') {
        startPolling(report.id);
      }
    } catch (err: unknown) {
      alert(`Could not open analysis ${analysisId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Open Evidence Drawer
  const handleOpenEvidence = (evidenceId: string) => {
    if (!currentAnalysis) return;
    const ev = currentAnalysis.evidence.find((e) => e.id === evidenceId);
    if (ev) {
      setSelectedEvidence(ev);
      setDrawerOpen(true);
    }
  };

  // Submit Controlled Verification or Comparison
  const handleSubmitReproduction = async (
    plan: VerificationPlan,
    isComparison: boolean,
  ) => {
    if (!currentAnalysis) return;

    if (isComparison) {
      await submitComparison(currentAnalysis.id, plan);
    } else {
      await submitVerification(currentAnalysis.id, plan);
    }

    // Refresh immediately and resume polling
    startPolling(currentAnalysis.id);
  };

  // Connected Repositories Management
  const handleConnectedNewRepo = (repo: ConnectedRepository) => {
    // Backend already persisted; update local state
    setConnectedRepos((prev) => [repo, ...prev.filter((r) => r.id !== repo.id)]);
    setSelectedRepoId(repo.id);
    saveSelectedRepoId(repo.id);
    setCurrentView('inbox');
  };

  const handleDisconnectRepo = async (repoId: number) => {
    try {
      await disconnectRepository(repoId);
      setConnectedRepos((prev) => prev.filter((r) => r.id !== repoId));
      if (selectedRepoId === repoId) {
        const remaining = connectedRepos.filter((r) => r.id !== repoId);
        const nextId = remaining[0]?.id ?? null;
        setSelectedRepoId(nextId);
        saveSelectedRepoId(nextId);
      }
    } catch (err: unknown) {
      alert(`Could not disconnect repository: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSelectRepo = (repoId: number) => {
    setSelectedRepoId(repoId);
    saveSelectedRepoId(repoId);
    setSelectedPR(null);
    setCurrentAnalysis(null);
    stopPolling();
    setCurrentView('inbox');
  };

  const handleToggleDevMode = (enabled: boolean) => {
    setIsDevMode(enabled && !HOSTED_WORKSPACE);
    setDevAdapterEnabled(enabled);
  };

  // If no repository is connected and repos have loaded, prompt with Connect Modal
  const isInitialSetup = !reposLoading && connectedRepos.length === 0;

  return (
    <div className="app-shell">
      {/* Left Navigation */}
      <Sidebar
        currentView={currentView}
        connectedRepositories={connectedRepos}
        selectedRepository={selectedRepository}
        health={health}
        isDevMode={isDevMode}
        onNavigate={(view) => {
          stopPolling();
          setCurrentView(view);
        }}
        onSelectRepository={handleSelectRepo}
        onOpenConnectModal={() => setConnectModalOpen(true)}
        onOpenSettingsModal={() => setSettingsModalOpen(true)}
      />

      {/* Main Workspace Area */}
      <main className="app-main" id="main-content">
        {/* View 1: Pull Request Inbox */}
        {currentView === 'inbox' && selectedRepository && (
          <PullRequestInbox
            repository={selectedRepository}
            pullRequests={pullRequests}
            isLoading={prLoading}
            error={prError}
            lastRefreshed={lastRefreshed}
            currentPage={prPage}
            hasMore={hasMorePRs}
            onPageChange={(page) => loadPullRequests(selectedRepository, page)}
            onRefresh={() => loadPullRequests(selectedRepository, prPage)}
            onSelectPR={handleSelectPR}
            onSwitchRepository={() => setConnectModalOpen(true)}
            isDevMode={isDevMode}
          />
        )}

        {/* View 2: PR Details & Inspection */}
        {currentView === 'pr_detail' && selectedRepository && selectedPR && (
          <PullRequestDetails
            repository={selectedRepository}
            pr={selectedPR}
            isSubmitting={isSubmittingAnalysis}
            onBackToInbox={() => setCurrentView('inbox')}
            onStartAnalysis={handleStartPRAnalysis}
            onReopenAnalysis={handleReopenAnalysis}
          />
        )}

        {/* View 3: Manual Investigation Option */}
        {currentView === 'manual' && (
          <ManualInvestigation
            currentRepository={selectedRepository}
            isSubmitting={isSubmittingAnalysis}
            onSubmit={handleStartManualAnalysis}
          />
        )}

        {/* View 4: Investigation History */}
        {currentView === 'history' && (
          <InvestigationHistory
            investigations={investigations}
            onOpenReport={handleReopenAnalysis}
          />
        )}

        {/* View 5: Live Investigation Workspace */}
        {currentView === 'investigation' && currentAnalysis && (
          <div className="investigation-workspace">
            {/* Top Back and Export Bar */}
            <div className="workspace-top-bar">
              <button
                type="button"
                className="btn-back"
                onClick={() => {
                  if (selectedPR) {
                    setCurrentView('pr_detail');
                  } else {
                    setCurrentView('inbox');
                  }
                }}
              >
                <IconArrowLeft size={14} />
                <span>{selectedPR ? `Back to PR #${selectedPR.number}` : 'Back to Inbox'}</span>
              </button>

              <div className="workspace-export-actions">
                <a
                  href={getExportUrl(currentAnalysis.id, 'json')}
                  download={`nobluff-${currentAnalysis.id}.json`}
                  className="btn btn-secondary btn-sm"
                  title="Download backend report as JSON"
                >
                  <IconDownload size={13} />
                  <span>Export JSON</span>
                </a>
                <a
                  href={getExportUrl(currentAnalysis.id, 'markdown')}
                  download={`nobluff-${currentAnalysis.id}.md`}
                  className="btn btn-secondary btn-sm"
                  title="Download backend report as Markdown"
                >
                  <IconFileCode size={13} />
                  <span>Export Markdown</span>
                </a>
              </div>
            </div>

            {/* Stage Progress (when running or encountering errors) */}
            {(currentAnalysis.stage !== 'complete' || isPolling) && (
              <InvestigationProgress
                stage={currentAnalysis.stage}
                analysisId={currentAnalysis.id}
                errors={currentAnalysis.errors}
                pollCount={pollCount}
                onStopWaiting={stopPolling}
                onRefreshNow={() => pollAnalysis(currentAnalysis.id)}
              />
            )}

            {currentAnalysis.warnings?.map((warning) => (
              <p key={warning} className="callout callout-warning">{warning}</p>
            ))}

            {/* Claims and Findings */}
            <ClaimsList
              claims={currentAnalysis.claims}
              findings={currentAnalysis.findings}
              evidence={currentAnalysis.evidence}
              onSelectEvidence={handleOpenEvidence}
              model={currentAnalysis.model}
            />

            {/* Same-Test Before & After Comparison */}
            {currentAnalysis.comparisons.length > 0 && (
              <ComparisonView
                comparisons={currentAnalysis.comparisons}
                executions={currentAnalysis.executions}
                originalRevision={currentAnalysis.revision}
                comparisonRevision={currentAnalysis.comparison_revision}
              />
            )}

            {/* Controlled Container Execution Results */}
            {currentAnalysis.executions.length > 0 && (
              <ExecutionResults
                executions={currentAnalysis.executions}
                approvedTests={currentAnalysis.approved_tests}
              />
            )}

            {/* Reproduction Test Approval Form */}
            {!HOSTED_WORKSPACE && currentAnalysis.claims.length > 0 && (
              <ReproductionForm
                claims={currentAnalysis.claims}
                hasComparisonRevision={Boolean(currentAnalysis.comparison_revision)}
                originalRevision={currentAnalysis.revision}
                comparisonRevision={currentAnalysis.comparison_revision}
                isRunning={isPolling}
                verificationEnabled={health?.verification ?? false}
                onSubmitRun={handleSubmitReproduction}
              />
            )}
          </div>
        )}
      </main>

      {/* Contextual Evidence Drawer */}
      <EvidenceDrawer
        isOpen={drawerOpen}
        evidence={selectedEvidence}
        execution={
          selectedEvidence?.execution_id
            ? currentAnalysis?.executions.find(
                (e) => e.id === selectedEvidence.execution_id,
              )
            : null
        }
        repositoryUrl={
          selectedEvidence?.revision === currentAnalysis?.source_revision
            ? currentAnalysis?.source_repository || currentAnalysis?.repository
            : currentAnalysis?.repository
        }
        onClose={() => setDrawerOpen(false)}
      />

      {/* Screen 1: Connect Repository Modal */}
      {(connectModalOpen || isInitialSetup) && (
        <ConnectRepositoryModal
          isOpen
          isInitialSetup={isInitialSetup}
          isDevMode={isDevMode}
          onClose={() => setConnectModalOpen(false)}
          onConnected={handleConnectedNewRepo}
        />
      )}

      {/* Settings & Status Modal */}
      <SettingsModal
        isOpen={settingsModalOpen}
        connectedRepositories={connectedRepos}
        selectedRepoId={selectedRepoId}
        health={health}
        healthLoading={healthLoading}
        isDevMode={isDevMode}
        onClose={() => setSettingsModalOpen(false)}
        onRefreshHealth={checkHealth}
        onSelectRepo={handleSelectRepo}
        onDisconnectRepo={handleDisconnectRepo}
        onToggleDevMode={handleToggleDevMode}
        onConnectNewRepo={() => {
          setSettingsModalOpen(false);
          setConnectModalOpen(true);
        }}
      />
    </div>
  );
}
