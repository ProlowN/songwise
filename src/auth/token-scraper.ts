const MUSIC_URL = "https://music.apple.com/us/browse";
const BETA_URL = "https://beta.music.apple.com";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const ASSET_JS_RE = /\/assets\/[^"'\\\s>]+\.js/g;

export async function scrapeDevToken(): Promise<string> {
  let method1Error: string | undefined;
  let method2Error: string | undefined;
  let method3Error: string | undefined;

  // Method 1: Extract from <meta> tag on music.apple.com (legacy web player)
  try {
    const token = await extractFromMeta(MUSIC_URL);
    if (token) return token;
    method1Error = "no token found in page meta tags";
  } catch (err) {
    method1Error = err instanceof Error ? err.message : String(err);
  }

  // Method 2: Extract from the current web-player JS bundle on music.apple.com
  try {
    const token = await extractFromJsBundle(MUSIC_URL);
    if (token) return token;
    method2Error = "no AMPWebPlay developer token found in JS bundle";
  } catch (err) {
    method2Error = err instanceof Error ? err.message : String(err);
  }

  // Method 3: Same JS-bundle extraction on beta.music.apple.com
  try {
    const token = await extractFromJsBundle(BETA_URL);
    if (token) return token;
    method3Error = "no AMPWebPlay developer token found in JS bundle";
  } catch (err) {
    method3Error = err instanceof Error ? err.message : String(err);
  }

  throw new Error(
    "Could not scrape developer token from Apple Music web player.\n" +
      `  Method 1 (${MUSIC_URL} meta): ${method1Error}\n` +
      `  Method 2 (${MUSIC_URL} JS): ${method2Error}\n` +
      `  Method 3 (${BETA_URL} JS): ${method3Error}`,
  );
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return res.text();
}

async function extractFromMeta(url: string): Promise<string | null> {
  const html = await fetchText(url);

  const match = html.match(
    /name="desktop-music-app\/config\/environment"\s+content="([^"]+)"/,
  );
  if (!match) return null;

  let config: Record<string, unknown>;
  try {
    const decoded = decodeURIComponent(match[1]);
    config = JSON.parse(decoded);
  } catch {
    throw new Error(`Found config meta tag on ${url} but could not parse it as JSON`);
  }
  return (config?.MEDIA_API as Record<string, unknown>)?.token as string ?? null;
}

async function extractFromJsBundle(url: string): Promise<string | null> {
  const html = await fetchText(url);
  const bundlePath = findWebPlayerBundlePath(html);
  if (!bundlePath) return null;

  const jsUrl = new URL(bundlePath, url).href;
  const js = await fetchText(jsUrl);
  return selectDeveloperToken(js);
}

/** Find the Apple Music web-player JS bundle path in page HTML. */
export function findWebPlayerBundlePath(html: string): string | null {
  const matches = html.match(ASSET_JS_RE) ?? [];
  if (matches.length === 0) return null;
  const indexBundle = matches.find((path) =>
    /\/assets\/index[^/]*\.js$/.test(path),
  );
  return indexBundle ?? matches[0] ?? null;
}

function decodeJwtJson(part: string): Record<string, unknown> | null {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString()) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
}

/**
 * Pick the MusicKit developer token from a JS bundle.
 * The web player embeds several JWTs; only the AMPWebPlay token is valid.
 */
export function selectDeveloperToken(js: string): string | null {
  const candidates = js.match(JWT_RE) ?? [];
  let ampWebPlay: string | null = null;

  for (const token of candidates) {
    const [headerPart, payloadPart] = token.split(".");
    if (!headerPart || !payloadPart) continue;

    const payload = decodeJwtJson(payloadPart);
    if (!payload || payload.iss !== "AMPWebPlay") continue;

    const header = decodeJwtJson(headerPart);
    if (header?.kid === "WebPlayKid") return token;
    ampWebPlay ??= token;
  }

  return ampWebPlay;
}
