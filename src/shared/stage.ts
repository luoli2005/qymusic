export const visualStages = ['lyrics', 'vinyl', 'spectrum', 'galaxy', 'ripple'] as const;
export type VisualStage = typeof visualStages[number];
export interface StageScene {
  visualStage: VisualStage;
  sceneDensity: number;
  sceneIntensity: number;
}

export function isVisualStage(value: unknown): value is VisualStage {
  return visualStages.some(stage => stage === value);
}

export function stageSnapshot({ visualStage, sceneDensity, sceneIntensity }: StageScene): StageScene {
  return { visualStage, sceneDensity, sceneIntensity };
}

export function readTrackStage(value: unknown): StageScene | undefined {
  if (!value || typeof value !== 'object') return;
  const { visualStage, sceneDensity, sceneIntensity } = value as Partial<StageScene>;
  if (!isVisualStage(visualStage) || !validPercent(sceneDensity) || !validPercent(sceneIntensity)) return;
  return { visualStage, sceneDensity, sceneIntensity };
}

function validPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100;
}
