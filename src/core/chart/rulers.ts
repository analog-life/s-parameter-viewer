import { t } from "../../i18n";
export interface ChartRuler {
  id: number;
  frequency: number;
}

export interface RulerCollection {
  rulers: ChartRuler[];
  selectedRulerId: number | null;
  nextId: number;
}

export function createRulerCollection(initialFrequency: number): RulerCollection {
  return {
    rulers: [{ id: 1, frequency: initialFrequency }],
    selectedRulerId: null,
    nextId: 2,
  };
}

export function rulerById(collection: RulerCollection, id: number | null): ChartRuler | undefined {
  return collection.rulers.find((ruler) => ruler.id === id);
}

function copyCollection(collection: RulerCollection): RulerCollection {
  return {
    ...collection,
    rulers: collection.rulers.map((ruler) => ({ ...ruler })),
  };
}

export function selectRuler(collection: RulerCollection, id: number | null): RulerCollection {
  const next = copyCollection(collection);
  next.selectedRulerId = rulerById(next, id)?.id ?? null;
  return next;
}

export function addRuler(collection: RulerCollection, frequency: number): RulerCollection {
  const next = copyCollection(collection);
  const ruler = { id: next.nextId, frequency };
  next.nextId += 1;
  next.rulers.push(ruler);
  next.selectedRulerId = ruler.id;
  return next;
}

export function moveRuler(collection: RulerCollection, id: number, frequency: number): RulerCollection {
  const next = copyCollection(collection);
  const ruler = rulerById(next, id);
  if (!ruler) throw new Error(t("找不到要移动的标尺。", "The ruler to move could not be found."));
  ruler.frequency = frequency;
  return next;
}

export function removeRuler(collection: RulerCollection, id: number): RulerCollection {
  const next = copyCollection(collection);
  next.rulers = next.rulers.filter((ruler) => ruler.id !== id);
  if (next.selectedRulerId === id) next.selectedRulerId = null;
  return next;
}
