import { describe, it, expect } from "vitest";
import {
  findWebPlayerBundlePath,
  selectDeveloperToken,
} from "../token-scraper.js";

function makeJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): string {
  const h = Buffer.from(JSON.stringify(header)).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${h}.${p}.fake-signature-bytes-for-fixture`;
}

describe("findWebPlayerBundlePath", () => {
  it("finds the current index~HASH.js bundle", () => {
    const html =
      '<script type="module" crossorigin src="/assets/index~CWTSFbAeD8.js"></script>';
    expect(findWebPlayerBundlePath(html)).toBe("/assets/index~CWTSFbAeD8.js");
  });

  it("still finds a legacy index-legacy bundle", () => {
    const html = '<script src="/assets/index-legacy-abc123.js"></script>';
    expect(findWebPlayerBundlePath(html)).toBe("/assets/index-legacy-abc123.js");
  });

  it("prefers an index bundle when other asset scripts are present", () => {
    const html = [
      '<script src="/assets/vendor-zzzz.js"></script>',
      '<script src="/assets/index~CWTSFbAeD8.js"></script>',
    ].join("");
    expect(findWebPlayerBundlePath(html)).toBe("/assets/index~CWTSFbAeD8.js");
  });

  it("returns null when no asset script is present", () => {
    expect(findWebPlayerBundlePath("<html><body>no scripts</body></html>")).toBe(
      null,
    );
  });
});

describe("selectDeveloperToken", () => {
  const otherA = makeJwt(
    { typ: "JWT", alg: "ES256", kid: "LT2ZDZSXNQ" },
    { iss: "5IKPP2IECQ", iat: 1, exp: 2 },
  );
  const otherB = makeJwt(
    { typ: "JWT", alg: "ES256", kid: "97DQU9QUD6" },
    { iss: "M62YD85FTQ", iat: 1, exp: 2, origin: "https://music.apple.com" },
  );
  const ampWebPlay = makeJwt(
    { typ: "JWT", alg: "ES256", kid: "WebPlayKid" },
    { iss: "AMPWebPlay", iat: 1, exp: 2 },
  );
  const ampWithoutKid = makeJwt(
    { typ: "JWT", alg: "ES256" },
    { iss: "AMPWebPlay", iat: 1, exp: 2 },
  );

  it("selects the AMPWebPlay / WebPlayKid token among other JWTs", () => {
    const js = `const a="${otherA}";const b="${otherB}";developerToken:"${ampWebPlay}"`;
    expect(selectDeveloperToken(js)).toBe(ampWebPlay);
  });

  it("does not pick the first JWT when it is not the developer token", () => {
    const js = `"${otherA}","${ampWebPlay}","${otherB}"`;
    expect(selectDeveloperToken(js)).toBe(ampWebPlay);
  });

  it("accepts JWTs whose header starts with eyJ0eXAi rather than eyJh", () => {
    expect(ampWebPlay.startsWith("eyJ0eXAi")).toBe(true);
    expect(selectDeveloperToken(`token=${ampWebPlay}`)).toBe(ampWebPlay);
  });

  it("falls back to an AMPWebPlay token when kid is missing", () => {
    const js = `"${otherA}","${ampWithoutKid}"`;
    expect(selectDeveloperToken(js)).toBe(ampWithoutKid);
  });

  it("prefers WebPlayKid when multiple AMPWebPlay tokens exist", () => {
    const js = `"${ampWithoutKid}","${ampWebPlay}"`;
    expect(selectDeveloperToken(js)).toBe(ampWebPlay);
  });

  it("returns null when no AMPWebPlay token is present", () => {
    expect(selectDeveloperToken(`"${otherA}","${otherB}"`)).toBe(null);
  });

  it("returns null for source with no JWTs", () => {
    expect(selectDeveloperToken("developerToken:Ga")).toBe(null);
  });
});
