/**
 * Isolated-only Jobber GraphQL fixtures.
 * Enabled when JOBBER_GRAPHQL_MOCK=1 and NODE_ENV !== production.
 * Never use with live customer data.
 */

function page(nodes, hasNext = false) {
  return {
    nodes,
    pageInfo: { hasNextPage: hasNext, endCursor: hasNext ? "cursor-2" : null },
  };
}

const FIXTURE = {
  account: { id: "jb-acct-mock", name: "Mock Jobber Co" },
  clients: page([
    {
      id: "jb-client-1",
      name: "Ada Lovelace",
      firstName: "Ada",
      lastName: "Lovelace",
      companyName: "",
      isCompany: false,
      jobberWebUri: "https://example.jobber.com/clients/1",
      emails: [{ address: "ada.mock@example.com", primary: true }],
      phones: [{ number: "555-0100", friendly: "(555) 010-0100", primary: true }],
      billingAddress: {
        street1: "10 Analytical Eng Ave",
        street2: "",
        city: "London",
        province: "ON",
        postalCode: "N1A1A1",
      },
      clientProperties: {
        nodes: [
          {
            id: "jb-prop-1",
            name: "Home",
            address: {
              street1: "10 Analytical Eng Ave",
              street2: "",
              city: "London",
              province: "ON",
              postalCode: "N1A1A1",
            },
          },
        ],
      },
      clientNotes: {
        nodes: [
          {
            __typename: "ClientNote",
            id: "jb-note-1",
            message: "Prefers morning visits",
            createdAt: "2026-01-02T12:00:00Z",
          },
        ],
      },
    },
  ]),
  jobs: page([
    {
      id: "jb-job-1",
      jobNumber: "1001",
      title: "Patio install",
      instructions: "Bring pavers",
      jobStatus: "active",
      client: { id: "jb-client-1" },
      property: {
        id: "jb-prop-1",
        address: {
          street1: "10 Analytical Eng Ave",
          city: "London",
          province: "ON",
          postalCode: "N1A1A1",
        },
      },
    },
  ]),
  quotes: page([
    {
      id: "jb-quote-1",
      quoteNumber: "Q-9",
      title: "Patio quote",
      quoteStatus: "draft",
      message: "Scope of work",
      client: { id: "jb-client-1" },
      lineItems: {
        nodes: [
          {
            id: "jb-li-1",
            name: "Pavers",
            description: "Concrete pavers",
            qty: 100,
            unitPrice: 4.5,
            total: 450,
          },
        ],
      },
    },
  ]),
  invoices: page([
    {
      id: "jb-inv-1",
      invoiceNumber: "INV-1",
      subject: "Deposit",
      invoiceStatus: "paid",
      amounts: { total: 225 },
      client: { id: "jb-client-1" },
      lineItems: {
        nodes: [
          {
            id: "jb-ili-1",
            name: "Deposit",
            description: "",
            qty: 1,
            unitPrice: 225,
            total: 225,
          },
        ],
      },
    },
  ]),
  requests: page([
    {
      id: "jb-req-1",
      title: "Estimate request",
      requestStatus: "new",
      details: "Interested in retaining wall",
      client: { id: "jb-client-1" },
    },
  ]),
  visits: page([
    {
      id: "jb-visit-1",
      title: "Site visit",
      instructions: "",
      startAt: "2026-02-01T15:00:00Z",
      endAt: "2026-02-01T16:00:00Z",
      completedAt: null,
      visitStatus: "upcoming",
      client: { id: "jb-client-1" },
      job: { id: "jb-job-1" },
    },
  ]),
  products: page([
    {
      id: "jb-prod-1",
      name: "Pavers",
      description: "Concrete paver",
      defaultUnitCost: 4.5,
      searchable: true,
    },
  ]),
};

export function isJobberGraphqlMockEnabled() {
  return (
    process.env.JOBBER_GRAPHQL_MOCK === "1" &&
    process.env.NODE_ENV !== "production"
  );
}

/**
 * Resolve fixture data for a Jobber GraphQL query string.
 */
export function mockJobberGraphqlData(query = "") {
  const q = String(query);
  if (/JobberAccount|\baccount\s*\{/.test(q)) {
    return { account: FIXTURE.account };
  }
  if (/JobberClients|\bclients\s*[\({]/.test(q)) {
    return { clients: FIXTURE.clients };
  }
  if (/JobberJobs|\bjobs\s*[\({]/.test(q)) {
    return { jobs: FIXTURE.jobs };
  }
  if (/JobberQuotes|\bquotes\s*[\({]/.test(q)) {
    return { quotes: FIXTURE.quotes };
  }
  if (/JobberInvoices|\binvoices\s*[\({]/.test(q)) {
    return { invoices: FIXTURE.invoices };
  }
  if (/JobberRequests|\brequests\s*[\({]/.test(q)) {
    return { requests: FIXTURE.requests };
  }
  if (/JobberVisits|\bvisits\s*[\({]/.test(q)) {
    return { visits: FIXTURE.visits };
  }
  if (/JobberProducts|\bproducts\s*[\({]/.test(q)) {
    return { products: FIXTURE.products };
  }
  return {};
}
