type FilterParams = {
  category?: string | string[];
  area?: string | string[];
};

type EventFilters = {
  category?: string;
  area?: string;
};

type FilterableEvent = {
  category: string;
  area?: string | null;
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value) || undefined;
}

export function readEventFilters(params: FilterParams): EventFilters {
  return {
    category: firstValue(params.category),
    area: firstValue(params.area),
  };
}

export function filterEvents<T extends FilterableEvent>(
  events: T[],
  { category, area }: EventFilters,
): T[] {
  return events.filter(
    (event) => (!category || event.category === category) && (!area || event.area === area),
  );
}
