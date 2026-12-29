/**
 * OpenAI function tools for FieldBase workspace operations agent.
 */

export const WORKSPACE_OPERATIONS_TOOLS = [
  {
    type: "function",
    function: {
      name: "searchClients",
      description:
        "Find clients by name, phone, email, or address. Leave query empty to list the most recent clients. Do not put words like show, list, all, or mis into query.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Name, phone, email, or address. Omit to list recent clients." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchJobs",
      description:
        "Find jobs by title or client name. Leave query empty to list the most recent jobs.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "Title or client. Omit to list recent jobs." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchEstimates",
      description:
        "Find estimates by client name or estimate number. Leave query empty to list the most recent estimates.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "Client or estimate number. Omit to list recent estimates." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchInvoices",
      description:
        "Find invoices. Use status unpaid for open balances and leave query empty unless the user named a client or invoice number.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          status: { type: "string", description: "Optional: unpaid" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchAppointments",
      description:
        "Find calendar appointments by title, client, or date. Leave query empty to list the latest appointments.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "Title, client, or date. Omit to list recent appointments." } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createClient",
      description: "Create a new client record.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          email: { type: "string" },
          phone: { type: "string" },
          address: { type: "string" },
          city: { type: "string" },
          state: { type: "string" },
          zip: { type: "string" },
          notes: { type: "string" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateClient",
      description: "Update an existing client by id.",
      parameters: {
        type: "object",
        properties: {
          clientId: { type: "string" },
          name: { type: "string" },
          email: { type: "string" },
          phone: { type: "string" },
          address: { type: "string" },
        },
        required: ["clientId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createEstimate",
      description:
        "Create an estimate with line items from the services catalog. Set send true to email the client.",
      parameters: {
        type: "object",
        properties: {
          clientName: { type: "string" },
          servicesDescription: {
            type: "string",
            description: "Comma-separated services e.g. spring cleanup, 10 yards mulch",
          },
          lineItems: {
            type: "array",
            items: {
              type: "object",
              properties: { name: { type: "string" } },
            },
          },
          tax: { type: "number" },
          notes: { type: "string" },
          address: { type: "string" },
          send: { type: "boolean", description: "Send to client immediately" },
        },
        required: ["clientName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createInvoice",
      description: "Create an invoice from a job title/query or manual line items.",
      parameters: {
        type: "object",
        properties: {
          jobTitle: { type: "string" },
          jobQuery: { type: "string" },
          clientName: { type: "string" },
          amount: { type: "number" },
          dueDate: { type: "string", description: "YYYY-MM-DD" },
          notes: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createContract",
      description: "Generate and save a contract from a matching estimate.",
      parameters: {
        type: "object",
        properties: {
          estimateQuery: { type: "string" },
          clientName: { type: "string" },
          jobTitle: { type: "string" },
          additionalTerms: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createJob",
      description: "Create a job/project for a client.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          clientName: { type: "string" },
          clientId: { type: "string" },
          address: { type: "string" },
          description: { type: "string" },
          status: { type: "string" },
          price: { type: "string" },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createAppointment",
      description:
        "Schedule a calendar appointment. Provide date YYYY-MM-DD and time HH:MM. Location must be a real US address (verified via Google).",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          clientName: { type: "string" },
          date: { type: "string" },
          time: { type: "string" },
          endTime: { type: "string" },
          location: { type: "string" },
          notes: { type: "string" },
          crew: { type: "string", description: "Crew name in notes if needed" },
        },
        required: ["clientName", "date", "time"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "sendEstimate",
      description: "Mark estimate sent and deliver email/SMS to client.",
      parameters: {
        type: "object",
        properties: {
          estimateId: { type: "string" },
          viaEmail: { type: "boolean" },
          viaText: { type: "boolean" },
        },
        required: ["estimateId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generatePDF",
      description: "Get PDF download path for an estimate or invoice.",
      parameters: {
        type: "object",
        properties: {
          entity: { type: "string", enum: ["estimate", "invoice"] },
          id: { type: "string" },
        },
        required: ["entity", "id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "searchPayrollEmployees",
      description: "Find payroll employees by name or email.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculateEmployeePaycheck",
      description:
        "Calculate a paycheck for an employee given hours and optional hourly rate. Example: Jorge 7 hours at $25/hour.",
      parameters: {
        type: "object",
        properties: {
          employeeName: { type: "string" },
          hoursRegular: { type: "number" },
          hourlyRate: { type: "number" },
        },
        required: ["employeeName", "hoursRegular"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "runPayrollForPeriod",
      description: "Create and calculate a pay run for the current week or period using approved time entries.",
      parameters: {
        type: "object",
        properties: {
          scheduleType: {
            type: "string",
            enum: ["weekly", "biweekly", "semimonthly", "monthly"],
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getPayrollReport",
      description: "Generate payroll report by date range, YTD, monthly, or by employee name.",
      parameters: {
        type: "object",
        properties: {
          reportType: {
            type: "string",
            enum: ["date_range", "weekly", "monthly", "quarterly", "ytd"],
          },
          startDate: { type: "string" },
          endDate: { type: "string" },
          employeeName: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "findEmployeesMissingHours",
      description: "List hourly employees with no time entries in the current pay period.",
      parameters: {
        type: "object",
        properties: {
          scheduleType: { type: "string", enum: ["weekly", "biweekly"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getJobPayrollCost",
      description:
        "Show payroll and labor burden cost for a project/job by name. Example: Glendale Lakes.",
      parameters: {
        type: "object",
        properties: { jobSearch: { type: "string" } },
        required: ["jobSearch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getLaborCostByProject",
      description: "List labor cost and burden for all projects/jobs this month.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "getProjectProfitSummary",
      description:
        "Show revenue, labor cost, and profit for a project. Example: What was the profit on Smith Patio Project?",
      parameters: {
        type: "object",
        properties: { jobSearch: { type: "string" } },
        required: ["jobSearch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getMaterialCostByProject",
      description: "Show material and vendor costs by project/job.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "listLosingJobs",
      description: "List jobs/projects that are losing money (negative gross profit).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "createInvoiceForJob",
      description: "Generate an invoice for a completed job by name. Supports progress, final, or full billing.",
      parameters: {
        type: "object",
        properties: {
          jobSearch: { type: "string" },
          billingType: { type: "string", enum: ["full", "progress", "final", "change_order"] },
        },
        required: ["jobSearch"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getMonthlyProfitReport",
      description: "Show monthly revenue, costs, and profit report.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "getOutstandingInvoices",
      description: "Show outstanding invoices and accounts receivable.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "getPayrollCostsThisMonth",
      description: "Show payroll and job expense costs for the current month.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "sendInvoice",
      description: "Email an invoice to the client by invoice id or search query.",
      parameters: {
        type: "object",
        properties: {
          invoiceId: { type: "string" },
          query: { type: "string", description: "Client name or invoice number" },
          recipientEmail: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recordInvoicePayment",
      description: "Record a manual payment against an invoice.",
      parameters: {
        type: "object",
        properties: {
          invoiceId: { type: "string" },
          query: { type: "string" },
          amount: { type: "number" },
          method: { type: "string", description: "cash, check, card, transfer, other" },
          reference: { type: "string" },
          paymentDate: { type: "string", description: "YYYY-MM-DD" },
        },
        required: ["amount"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getScheduleForRange",
      description:
        "List jobs, estimates, and appointments for a date range. Use range: today, tomorrow, this_week, this_month or from/to YYYY-MM-DD.",
      parameters: {
        type: "object",
        properties: {
          range: { type: "string" },
          from: { type: "string" },
          to: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "detectScheduleConflicts",
      description: "Find overlapping appointments on a date and suggest open time slots.",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string", description: "YYYY-MM-DD" },
          time: { type: "string", description: "HH:MM optional" },
        },
        required: ["date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateAppointment",
      description: "Reschedule or edit an appointment by id or search query.",
      parameters: {
        type: "object",
        properties: {
          appointmentId: { type: "string" },
          query: { type: "string" },
          date: { type: "string" },
          time: { type: "string" },
          endTime: { type: "string" },
          location: { type: "string" },
          crew: { type: "string" },
          status: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cancelAppointment",
      description: "Cancel an appointment by id or search query.",
      parameters: {
        type: "object",
        properties: {
          appointmentId: { type: "string" },
          query: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateJob",
      description: "Update a job — reschedule due date, assign crew, change status.",
      parameters: {
        type: "object",
        properties: {
          jobId: { type: "string" },
          jobSearch: { type: "string" },
          dueDate: { type: "string" },
          status: { type: "string" },
          crew: { type: "string" },
          title: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "convertEstimateToJob",
      description: "Convert an approved estimate into a job/project.",
      parameters: {
        type: "object",
        properties: {
          estimateId: { type: "string" },
          estimateQuery: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "createPayrollEmployee",
      description: "Add a new payroll employee.",
      parameters: {
        type: "object",
        properties: {
          firstName: { type: "string" },
          lastName: { type: "string" },
          email: { type: "string" },
          phone: { type: "string" },
          hourlyRate: { type: "number" },
          payType: { type: "string", enum: ["hourly", "salary"] },
        },
        required: ["firstName", "lastName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "deactivatePayrollEmployee",
      description: "Mark a payroll employee inactive (remove from active roster).",
      parameters: {
        type: "object",
        properties: {
          employeeId: { type: "string" },
          employeeName: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "findDuplicateEmployees",
      description: "Find duplicate payroll employees by name, email, or phone.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "cleanupDuplicateEmployees",
      description:
        "Delete safe duplicate employees (no payroll history). Use after findDuplicateEmployees.",
      parameters: {
        type: "object",
        properties: {
          employeeIds: {
            type: "array",
            items: { type: "string" },
            description: "Optional specific ids; defaults to all safe duplicates",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "approvePayrollRun",
      description: "Approve the latest calculated pay run or a specific runId.",
      parameters: {
        type: "object",
        properties: { runId: { type: "string" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "getSubscriptionStatus",
      description: "Explain trial, subscription, and account access status.",
      parameters: { type: "object", properties: {} },
    },
  },
];
