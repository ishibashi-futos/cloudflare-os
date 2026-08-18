import { describe, expect, it } from "vitest";
import { validateModelHeaders } from "@gadgets/workshop-shared/api";

// validateModelHeaders() guards AiModelConfig.headers (see api.ts). It runs on both sides: the
// Add Model dialog calls it to report which header is wrong, and addModel() calls it again on
// arrival, since the dialog is not the only thing that can reach the RPC.

describe("validateModelHeaders", () => {
  it("accepts ordinary headers", () => {
    expect(() => validateModelHeaders({})).not.toThrow();
    expect(() => validateModelHeaders({
      "X-Tenant": "acme",
      Authorization: "Bearer proxy-secret",
      "x-custom-1": "",
    })).not.toThrow();
  });

  it("rejects a name that is not an HTTP field name", () => {
    for (const name of ["", "X Tenant", "X:Tenant", "X\nTenant", "ヘッダ"]) {
      expect(() => validateModelHeaders({ [name]: "v" })).toThrow("Invalid header name");
    }
  });

  it("rejects a value carrying control characters", () => {
    // The one that matters: a newline in a value would end the header and start another.
    for (const value of ["a\r\nX-Injected: b", "a\nb", "a\0b"]) {
      expect(() => validateModelHeaders({ "X-Tenant": value }))
          .toThrow('Invalid value for header "X-Tenant"');
    }
  });

  it("rejects a name that would not survive the trip to the provider", () => {
    // Assigning "__proto__" to a plain object sets the prototype rather than adding a property,
    // so a header by that name would be dropped rather than sent.
    expect(() => validateModelHeaders({ ["__proto__"]: "v" }))
        .toThrow("collides with a built-in object property");
  });

  it("rejects two spellings of one name", () => {
    // Field names are case-insensitive, so these are one header configured twice, not two.
    expect(() => validateModelHeaders({ "X-Tenant": "a", "x-tenant": "b" }))
        .toThrow("Duplicate header");
  });
});
