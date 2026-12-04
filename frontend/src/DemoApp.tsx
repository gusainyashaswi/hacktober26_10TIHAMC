import { useEffect, useState } from 'react';
import { fetchAnalysis, getExportUrl } from './api/client';
import { EvidenceDrawer } from './components/evidence/EvidenceDrawer';
import { ClaimsList } from './components/investigation/ClaimsList';
import { ComparisonView } from './components/verification/ComparisonView';
import { ExecutionResults } from './components/verification/ExecutionResults';
import { AnalysisReport, Evidence } from './types/analysis';
import './demo.css';

const examples = [
  {
    id: 'unicode',
    title: 'Unicode CSV export',
    description: 'The same regression test fails before the fix and passes after it.',
  },
  {
    id: 'contradicted',
    title: 'CSV encoding claim',
    description: 'The cited source contradicts a claim that the exporter uses UTF-8.',
  },
  {
    id: 'inconclusive',
    title: 'Database failure hypothesis',
    description: 'The available evidence leaves the proposed cause unverified.',
  },
];

export default function DemoApp() {
  const [selected, setSelected] = useState(examples[0]);
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchAnalysis(selected.id)
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch(() => {
        if (!cancelled) setError('The example report could not be loaded.');
      });
    return () => { cancelled = true; };
  }, [selected, retry]);

  return (
    <div className="demo-shell">
      <aside className="demo-sidebar" aria-label="Example investigations">
        <header className="sidebar-brand">
          <div className="brand-title-wrap">
            <span className="brand-logo-mark" aria-hidden="true" />
            <h1 className="brand-wordmark">NoBluff</h1>
          </div>
          <p className="brand-subtitle">Hacktober project</p>
        </header>
        <nav aria-label="Recorded examples" className="demo-examples">
          {examples.map((example) => (
            <button
              key={example.id}
              type="button"
              className="nav-item"
              aria-pressed={selected.id === example.id}
              onClick={() => {
                if (selected.id === example.id) return;
                setReport(null);
                setEvidence(null);
                setError('');
                setSelected(example);
              }}
            >
              {example.title}
            </button>
          ))}
        </nav>
        <a className="demo-source" href="https://github.com/gusainyashaswi/hacktober26_10TIHAMC">
          Project source on GitHub
        </a>
      </aside>
      <main className="demo-main">
        <header className="demo-header">
          <div>
            <p className="brand-subtitle">Recorded investigation</p>
            <h2>{selected.title}</h2>
            <p className="section-lead">{selected.description}</p>
          </div>
          {report && (
            <div className="workspace-export-actions" aria-label="Download report">
              <a className="btn btn-secondary btn-sm" href={getExportUrl(selected.id, 'json')}>Export JSON</a>
              <a className="btn btn-secondary btn-sm" href={getExportUrl(selected.id, 'markdown')}>Export Markdown</a>
            </div>
          )}
        </header>
        <p className="demo-note">
          Explore actual Qwen3 and Docker results from the project’s synthetic fixtures.
          This public demo serves recorded reports and evidence.
        </p>
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button type="button" className="btn btn-secondary" onClick={() => { setError(''); setRetry((count) => count + 1); }}>
              Retry
            </button>
          </div>
        ) : !report ? (
          <p role="status" className="section-lead">Loading investigation…</p>
        ) : (
          <div className="investigation-workspace">
            <ClaimsList
              claims={report.claims}
              findings={report.findings}
              evidence={report.evidence}
              onSelectEvidence={(id) => setEvidence(report.evidence.find((item) => item.id === id) ?? null)}
            />
            <ComparisonView
              comparisons={report.comparisons}
              executions={report.executions}
              originalRevision={report.revision}
              comparisonRevision={report.comparison_revision}
            />
            {report.executions.length > 0 && (
              <ExecutionResults executions={report.executions} approvedTests={report.approved_tests} />
            )}
            <EvidenceDrawer
              isOpen={evidence !== null}
              evidence={evidence}
              execution={report.executions.find((item) => item.id === evidence?.execution_id)}
              onClose={() => setEvidence(null)}
            />
          </div>
        )}
      </main>
    </div>
  );
}
