/**
 * Consistent API response helpers (used by the contact form route).
 *
 * Shape contract:
 *   Success → { ok: true, data: T, meta?: { ... } }
 *   Error   → { ok: false, error: { code: string, message: string, details?: unknown, retryable: boolean } }
 */

import { NextResponse } from "next/server";

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta?: {
    generatedAt?: string;
    [key: string]: unknown;
  };
}

export interface ApiError {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    retryable: boolean;
  };
}

export type ApiResult<T> = ApiSuccess<T> | ApiError;

export type ErrorCode = "BAD_REQUEST" | "NOT_FOUND" | "INTERNAL_ERROR" | "TIMEOUT";

export function apiOk<T>(data: T, meta?: ApiSuccess<T>["meta"]): NextResponse<ApiSuccess<T>> {
  return NextResponse.json({ ok: true, data, meta: { generatedAt: new Date().toISOString(), ...meta } }, { status: 200 });
}

export function apiError(
  code: ErrorCode,
  message: string,
  httpStatus = 500,
  opts: { details?: unknown; retryable?: boolean } = {}
): NextResponse<ApiError> {
  return NextResponse.json(
    {
      ok: false,
      error: { code, message, details: opts.details, retryable: opts.retryable ?? code === "TIMEOUT" },
    },
    { status: httpStatus }
  );
}
