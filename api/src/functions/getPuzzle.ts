import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { BlobServiceClient } from "@azure/storage-blob";
import { fetchPuzzle, GameBoard, isValidDateKey } from "../puzzleSource";

const CONTAINER_NAME = "puzzles";

async function getBlobClient() {
  const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;
  if (!connectionString) {
    throw new Error("AZURE_STORAGE_CONNECTION_STRING not configured");
  }
  const blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
  const containerClient = blobServiceClient.getContainerClient(CONTAINER_NAME);
  
  // Create container if it doesn't exist
  await containerClient.createIfNotExists();
  
  return containerClient;
}

async function getCachedPuzzle(dateKey: string): Promise<GameBoard | null> {
  try {
    const containerClient = await getBlobClient();
    const blobClient = containerClient.getBlobClient(`${dateKey}.json`);
    
    const exists = await blobClient.exists();
    if (!exists) return null;
    
    const downloadResponse = await blobClient.download();
    const content = await streamToString(downloadResponse.readableStreamBody!);
    return JSON.parse(content) as GameBoard;
  } catch (error) {
    console.error("Error reading from blob storage:", error);
    return null;
  }
}

async function cachePuzzle(dateKey: string, puzzle: GameBoard): Promise<void> {
  const containerClient = await getBlobClient();
  const blockBlobClient = containerClient.getBlockBlobClient(`${dateKey}.json`);
  
  const content = JSON.stringify(puzzle);
  await blockBlobClient.upload(content, Buffer.byteLength(content, "utf8"), {
    blobHTTPHeaders: { blobContentType: "application/json" }
  });
  
  console.log(`Cached puzzle for ${dateKey}`);
}

async function streamToString(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
  });
}

function getFallbackPuzzle(): GameBoard {
  const categories = [
    { id: '1', label: 'WET WEATHER', words: ['HAIL', 'RAIN', 'SLEET', 'SNOW'], color: 'YELLOW', difficulty: 1 },
    { id: '2', label: 'WORDS IN A SONG', words: ['BRIDGE', 'CHORUS', 'HOOK', 'VERSE'], color: 'GREEN', difficulty: 2 },
    { id: '3', label: 'THINGS THAT SPIN', words: ['RECORD', 'TOP', 'WHEEL', 'YOYO'], color: 'BLUE', difficulty: 3 },
    { id: '4', label: '___ BALL', words: ['EIGHT', 'FIRE', 'MEAT', 'MOTH'], color: 'PURPLE', difficulty: 4 },
  ];
  return {
    date: "Fallback Puzzle",
    categories,
    allWords: categories.flatMap(c => c.words)
  };
}

export async function getPuzzle(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  context.log("getPuzzle function triggered");
  
  // Get date from query param or use today's date
  // The client sends their local date to handle timezone differences
  const dateParam = request.query.get("date");
  const dateKey = dateParam || new Date().toISOString().split('T')[0];
  if (!isValidDateKey(dateKey)) {
    return {
      status: 400,
      jsonBody: { error: "Invalid 'date' parameter; expected YYYY-MM-DD" }
    };
  }
  
  context.log(`Fetching puzzle for date: ${dateKey}`);
  
  try {
    // Check cache first
    let puzzle = await getCachedPuzzle(dateKey);
    
    if (puzzle) {
      context.log(`Cache hit for ${dateKey}`);
      // Shuffle words for variety
      puzzle.allWords = [...puzzle.allWords].sort(() => Math.random() - 0.5);
      return {
        status: 200,
        jsonBody: { puzzle, cached: true }
      };
    }
    
    context.log(`Cache miss for ${dateKey}, fetching from NYT`);
    
    try {
      puzzle = await fetchPuzzle(dateKey);
      
      // Cache the puzzle for future users
      try {
        await cachePuzzle(dateKey, puzzle);
        context.log(`Successfully cached puzzle for ${dateKey}`);
      } catch (err) {
        context.error("Failed to cache puzzle:", err);
        // Continue anyway - caching failure shouldn't break the response
      }
      
      // Shuffle words
      puzzle.allWords = puzzle.allWords.sort(() => Math.random() - 0.5);
      
      return {
        status: 200,
        jsonBody: { puzzle, cached: false }
      };
    } catch (apiError) {
      context.error("Puzzle source fetch failed:", apiError);
      const fallback = getFallbackPuzzle();
      return {
        status: 200,
        jsonBody: { puzzle: fallback, cached: false, fallback: true }
      };
    }
  } catch (error) {
    context.error("getPuzzle error:", error);
    return {
      status: 500,
      jsonBody: { error: "Failed to fetch puzzle" }
    };
  }
}

app.http("getPuzzle", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "puzzle",
  handler: getPuzzle
});

// Reset puzzle cache - requires secret token
export async function resetPuzzle(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  context.log("resetPuzzle function triggered");
  
  const dateParam = request.query.get("date");
  if (!dateParam) {
    return {
      status: 400,
      jsonBody: { error: "Missing required 'date' parameter" }
    };
  }
  
  // Read token from request body
  let token: string | undefined;
  try {
    const body = await request.json() as { token?: string };
    token = body.token;
  } catch {
    return {
      status: 400,
      jsonBody: { error: "Invalid request body" }
    };
  }
  
  if (!token) {
    return {
      status: 400,
      jsonBody: { error: "Missing required 'token' in body" }
    };
  }
  
  // Validate token against environment variable
  const resetSecret = process.env.RESET_SECRET;
  if (!resetSecret || token !== resetSecret) {
    context.warn("Invalid reset token attempt");
    return {
      status: 401,
      jsonBody: { error: "Invalid token" }
    };
  }
  
  try {
    const containerClient = await getBlobClient();
    const blobClient = containerClient.getBlobClient(`${dateParam}.json`);
    
    const exists = await blobClient.exists();
    if (!exists) {
      context.log(`No cached puzzle found for ${dateParam}`);
      return {
        status: 200,
        jsonBody: { message: "No cached puzzle to delete", deleted: false }
      };
    }
    
    await blobClient.delete();
    context.log(`Deleted cached puzzle for ${dateParam}`);
    
    return {
      status: 200,
      jsonBody: { message: "Cache cleared successfully", deleted: true }
    };
  } catch (error) {
    context.error("resetPuzzle error:", error);
    return {
      status: 500,
      jsonBody: { error: "Failed to reset cache" }
    };
  }
}

app.http("resetPuzzle", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "puzzle/reset",
  handler: resetPuzzle
});
