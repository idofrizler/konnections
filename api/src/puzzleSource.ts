export interface Category {
  id: string;
  label: string;
  words: string[];
  color: string;
  difficulty: number;
}

export interface GameBoard {
  date: string;
  categories: Category[];
  allWords: string[];
}

const COLORS = ["YELLOW", "GREEN", "BLUE", "PURPLE"];

export function isValidDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const date = new Date(`${dateKey}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === dateKey;
}

export async function fetchPuzzle(dateKey: string): Promise<GameBoard> {
  if (!isValidDateKey(dateKey)) {
    throw new Error("Invalid puzzle date");
  }

  const response = await fetch(
    `https://www.nytimes.com/svc/connections/v2/${dateKey}.json`,
    { signal: AbortSignal.timeout(15000) }
  );
  if (!response.ok) {
    throw new Error(`Puzzle source returned HTTP ${response.status}`);
  }

  const data = await response.json();
  if (
    data?.status !== "OK" ||
    data.print_date !== dateKey ||
    !Array.isArray(data.categories) ||
    data.categories.length !== 4
  ) {
    throw new Error("Invalid puzzle source response or date mismatch");
  }

  const categories: Category[] = data.categories.map((category: any, index: number) => {
    if (
      typeof category?.title !== "string" ||
      !category.title.trim() ||
      !Array.isArray(category.cards) ||
      category.cards.length !== 4 ||
      category.cards.some((card: any) => typeof card?.content !== "string" || !card.content.trim())
    ) {
      throw new Error("Invalid puzzle category");
    }

    return {
      id: `${dateKey}-${index + 1}`,
      label: category.title.trim(),
      words: category.cards.map((card: { content: string }) => card.content.trim()),
      color: COLORS[index],
      difficulty: index + 1
    };
  });

  const allWords = categories.flatMap(category => category.words);
  if (new Set(allWords.map(word => word.toUpperCase())).size !== 16) {
    throw new Error("Puzzle must contain 16 unique words");
  }

  return {
    date: new Date(`${dateKey}T00:00:00Z`).toLocaleDateString("en-US", {
      month: "long", day: "numeric", year: "numeric", timeZone: "UTC"
    }),
    categories,
    allWords
  };
}
