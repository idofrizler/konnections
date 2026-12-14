const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { fetchPuzzle } = require("../dist/puzzleSource");

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });

function fixture() {
  return {
    status: "OK",
    print_date: "2026-12-14",
    categories: Array.from({ length: 4 }, (_, i) => ({
      title: `Category ${i + 1}`,
      cards: Array.from({ length: 4 }, (_, j) => ({ content: `WORD-${i}-${j}`, position: i * 4 + j }))
    }))
  };
}

test("fetches the exact date and maps NYT category order to difficulty and color", async () => {
  global.fetch = async (url, options) => {
    assert.equal(url, "https://www.nytimes.com/svc/connections/v2/2026-12-14.json");
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(fixture());
  };
  const puzzle = await fetchPuzzle("2026-12-14");
  assert.equal(puzzle.date, "December 14, 2026");
  assert.deepEqual(puzzle.categories.map(c => [c.label, c.color, c.difficulty]), [
    ["Category 1", "YELLOW", 1], ["Category 2", "GREEN", 2],
    ["Category 3", "BLUE", 3], ["Category 4", "PURPLE", 4]
  ]);
  assert.equal(new Set(puzzle.categories.map(c => c.id)).size, 4);
  assert.deepEqual(puzzle.allWords, fixture().categories.flatMap(c => c.cards.map(w => w.content)));
});

test("rejects malformed or impossible dates without contacting the source", async () => {
  global.fetch = async () => { assert.fail("Must not fetch invalid dates"); };
  for (const date of ["2026-02-30", "2026-13-01", "2026-2-01", "../2026-12-14", ""]) {
    await assert.rejects(fetchPuzzle(date), /Invalid puzzle date/);
  }
});

test("rejects unavailable, non-JSON, and failed network responses", async () => {
  global.fetch = async () => new Response("", { status: 404 });
  await assert.rejects(fetchPuzzle("2026-12-14"), /HTTP 404/);
  global.fetch = async () => new Response("<html>Blocked</html>");
  await assert.rejects(fetchPuzzle("2026-12-14"), SyntaxError);
  global.fetch = async () => { throw new Error("Network timeout"); };
  await assert.rejects(fetchPuzzle("2026-12-14"), /Network timeout/);
});

test("rejects wrong dates and malformed boards instead of caching an incorrect puzzle", async () => {
  const changes = [
    d => { d.print_date = "2026-12-13"; },
    d => { d.status = "ERROR"; },
    d => { d.categories.pop(); },
    d => { d.categories[0].cards.pop(); },
    d => { d.categories[0].title = " "; },
    d => { d.categories[0].cards[0] = null; },
    d => { d.categories[0].cards[0].content = " "; },
    d => { d.categories[0].cards[0].content = "word-1-0"; }
  ];
  for (const change of changes) {
    const data = fixture();
    change(data);
    global.fetch = async () => Response.json(data);
    await assert.rejects(fetchPuzzle("2026-12-14"), /Invalid puzzle|16 unique words/);
  }
});
