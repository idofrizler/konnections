const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const { BlobServiceClient } = require("@azure/storage-blob");
const { HttpRequest } = require("@azure/functions");
const { getPuzzle } = require("../dist/functions/getPuzzle");

const originalFetch = global.fetch;
const originalBlobClient = BlobServiceClient.fromConnectionString;
const originalConnection = process.env.AZURE_STORAGE_CONNECTION_STRING;
const context = { log() {}, error() {} };
afterEach(() => {
  global.fetch = originalFetch;
  BlobServiceClient.fromConnectionString = originalBlobClient;
  if (originalConnection === undefined) delete process.env.AZURE_STORAGE_CONNECTION_STRING;
  else process.env.AZURE_STORAGE_CONNECTION_STRING = originalConnection;
});

function request(date = "2026-12-14") {
  return new HttpRequest({ method: "GET", url: `http://localhost/api/puzzle?date=${date}` });
}

function storage(cached = null, failUpload = false) {
  const uploads = [];
  process.env.AZURE_STORAGE_CONNECTION_STRING = "test";
  BlobServiceClient.fromConnectionString = () => ({
    getContainerClient: () => ({
      createIfNotExists: async () => {},
      getBlobClient: () => ({
        exists: async () => cached !== null,
        download: async () => ({ readableStreamBody: Readable.from([JSON.stringify(cached)]) })
      }),
      getBlockBlobClient: () => ({
        upload: async (content, length) => {
          if (failUpload) throw new Error("Storage unavailable");
          assert.equal(length, Buffer.byteLength(content, "utf8"));
          uploads.push(JSON.parse(content));
        }
      })
    })
  });
  return uploads;
}

function source() {
  return {
    status: "OK",
    print_date: "2026-12-14",
    categories: Array.from({ length: 4 }, (_, i) => ({
      title: `Cat\u00e9gory ${i}`,
      cards: Array.from({ length: 4 }, (_, j) => ({ content: `WORD-${i}-${j}` }))
    }))
  };
}

test("fetches and caches a valid puzzle, including non-ASCII text", async () => {
  const uploads = storage();
  global.fetch = async () => Response.json(source());
  const result = await getPuzzle(request(), context);
  assert.equal(result.status, 200);
  assert.equal(result.jsonBody.cached, false);
  assert.equal(result.jsonBody.fallback, undefined);
  assert.equal(result.jsonBody.puzzle.allWords.length, 16);
  assert.equal(uploads.length, 1);
  assert.deepEqual(uploads[0].categories, result.jsonBody.puzzle.categories);
});

test("serves a cache hit without contacting the upstream source", async () => {
  const cached = { date: "December 14, 2026", categories: [], allWords: ["CACHED"] };
  const uploads = storage(cached);
  global.fetch = async () => { assert.fail("Must not fetch on a cache hit"); };
  const result = await getPuzzle(request(), context);
  assert.deepEqual(result.jsonBody, { puzzle: cached, cached: true });
  assert.equal(uploads.length, 0);
});

test("returns the existing fallback without caching on source failure", async () => {
  const uploads = storage();
  global.fetch = async () => new Response("", { status: 503 });
  const result = await getPuzzle(request(), context);
  assert.equal(result.jsonBody.fallback, true);
  assert.equal(result.jsonBody.puzzle.date, "Fallback Puzzle");
  assert.equal(uploads.length, 0);
});

test("still serves the fetched puzzle when storage upload fails", async () => {
  storage(null, true);
  global.fetch = async () => Response.json(source());
  const result = await getPuzzle(request(), context);
  assert.equal(result.jsonBody.fallback, undefined);
  assert.equal(result.jsonBody.puzzle.date, "December 14, 2026");
});

test("rejects invalid dates before storage or upstream access", async () => {
  BlobServiceClient.fromConnectionString = () => { assert.fail("Must not access storage"); };
  global.fetch = async () => { assert.fail("Must not fetch"); };
  const result = await getPuzzle(request("2026-02-30"), context);
  assert.equal(result.status, 400);
});
