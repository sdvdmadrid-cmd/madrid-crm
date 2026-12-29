import {
  JOBBER_GRAPHQL_URL,
  JOBBER_GRAPHQL_VERSION,
} from "./config.js";
import {
  isJobberGraphqlMockEnabled,
  mockJobberGraphqlData,
} from "./mock-graphql.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

/**
 * Execute a Jobber GraphQL operation with light retries for rate limits.
 * @param {string} accessToken
 * @param {string} query
 * @param {object} [variables]
 * @param {{ retries?: number }} [options]
 */
export async function jobberGraphql(
  accessToken,
  query,
  variables = {},
  options = {},
) {
  if (isJobberGraphqlMockEnabled()) {
    return mockJobberGraphqlData(query);
  }

  const maxRetries = Number.isFinite(options.retries) ? options.retries : 4;
  let attempt = 0;
  let lastError = null;

  while (attempt <= maxRetries) {
    try {
      const response = await fetch(JOBBER_GRAPHQL_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "X-JOBBER-GRAPHQL-VERSION": JOBBER_GRAPHQL_VERSION,
        },
        body: JSON.stringify({ query, variables }),
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (isRetryableStatus(response.status) && attempt < maxRetries) {
          const retryAfter = Number(response.headers.get("retry-after"));
          const delayMs = Number.isFinite(retryAfter)
            ? Math.min(Math.max(retryAfter * 1000, 500), 15_000)
            : Math.min(500 * 2 ** attempt, 8_000);
          await sleep(delayMs);
          attempt += 1;
          continue;
        }
        const message =
          payload?.message ||
          payload?.error_description ||
          `Jobber API HTTP ${response.status}`;
        throw new Error(message);
      }

      if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
        const first = payload.errors[0];
        const message = first?.message || "Jobber GraphQL error";
        const retryable =
          /rate.?limit|throttl|timeout|temporar/i.test(message) ||
          first?.extensions?.code === "THROTTLED";
        if (retryable && attempt < maxRetries) {
          await sleep(Math.min(750 * 2 ** attempt, 10_000));
          attempt += 1;
          continue;
        }
        throw new Error(message);
      }

      return payload.data || {};
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries) break;
      await sleep(Math.min(500 * 2 ** attempt, 8_000));
      attempt += 1;
    }
  }

  throw lastError || new Error("Jobber GraphQL request failed");
}

/**
 * Try queries in order until one paginates successfully (API version drift).
 */
export async function paginateJobberConnectionWithFallback({
  accessToken,
  connectionPath,
  queries,
  onPage,
  pageSize = 25,
}) {
  const list = Array.isArray(queries) ? queries.filter(Boolean) : [];
  if (!list.length) {
    throw new Error("No Jobber GraphQL queries provided");
  }

  let lastError = null;
  for (const query of list) {
    try {
      await paginateJobberConnection({
        accessToken,
        connectionPath,
        query,
        onPage,
        pageSize,
      });
      return;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("Jobber GraphQL pagination failed");
}

export async function paginateJobberConnection({
  accessToken,
  connectionPath,
  query,
  onPage,
  pageSize = 25,
}) {
  let cursor = null;
  let hasNextPage = true;
  const pathParts = connectionPath.split(".");

  while (hasNextPage) {
    const data = await jobberGraphql(accessToken, query, {
      cursor,
      first: pageSize,
    });

    let connection = data;
    for (const part of pathParts) {
      connection = connection?.[part];
    }

    const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
    if (nodes.length) {
      await onPage(nodes);
    }

    hasNextPage = Boolean(connection?.pageInfo?.hasNextPage);
    cursor = connection?.pageInfo?.endCursor || null;
    if (hasNextPage && !cursor) break;
  }
}
