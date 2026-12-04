import type { AnalysisReport } from '../types/analysis';
import type { ConnectedRepository, InvestigationRecord } from '../types/repository';

const repositoryKey = 'nobluff.hosted.repositories';
const reportKey = 'nobluff.hosted.reports';

type SavedReview = {
  report: AnalysisReport;
  markdown: string;
  context?: InvestigationRecord['context'];
};

function read<T>(key: string): T[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function hostedRepositories() {
  return read<ConnectedRepository>(repositoryKey);
}

export function saveHostedRepository(repository: ConnectedRepository) {
  const repositories = hostedRepositories().filter((item) => item.id !== repository.id);
  localStorage.setItem(repositoryKey, JSON.stringify([repository, ...repositories]));
}

export function removeHostedRepository(id: number) {
  localStorage.setItem(repositoryKey, JSON.stringify(hostedRepositories().filter((item) => item.id !== id)));
}

export function hostedRepository(id: number) {
  return hostedRepositories().find((item) => item.id === id);
}

type HostRecord = { record: InvestigationRecord; report: AnalysisReport; markdown: string };

export function saveHostedReview(result: SavedReview) {
  const { report, markdown, context = {} } = result;
  const record = {
    id: report.id,
    created_at: new Date().toISOString(),
    repository: report.repository,
    revision: report.revision,
    comparison_revision: report.comparison_revision ?? null,
    stage: report.stage,
    context,
  };
  const stored = read<HostRecord>(reportKey);
  const next = [{ record, report, markdown }, ...stored.filter((item) => item.record.id !== report.id)].slice(0, 20);
  while (next.length > 1 && JSON.stringify(next).length > 1_500_000) next.pop();
  localStorage.setItem(reportKey, JSON.stringify(next));
}

export function hostedReview(id: string) {
  return read<HostRecord>(reportKey).find((item) => item.record.id === id);
}

export function hostedHistory(repository?: string): InvestigationRecord[] {
  return read<HostRecord>(reportKey)
    .map((item) => item.record)
    .filter((item) => repository === undefined || item.repository.toLowerCase() === repository.toLowerCase());
}
