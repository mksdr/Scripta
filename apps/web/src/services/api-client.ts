import {
  apiErrorResponseSchema,
  createNoteResponseSchema,
  createReportResponseSchema,
  getNoteResponseSchema,
  rotateTokenResponseSchema,
  updateNoteResponseSchema,
  updateSettingsResponseSchema,
  type ApiErrorCode,
  type CreateNoteRequest,
  type CreateNoteResponse,
  type CreateReportRequest,
  type CreateReportResponse,
  type GetNoteResponse,
  type RotateTokenRequest,
  type RotateTokenResponse,
  type UpdateNoteRequest,
  type UpdateNoteResponse,
  type UpdateSettingsRequest,
  type UpdateSettingsResponse,
} from '@scripta/protocol';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode | 'NETWORK_ERROR';

  constructor(status: number, code: ApiErrorCode | 'NETWORK_ERROR', message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const raw: unknown = await response.json();
    const parsed = apiErrorResponseSchema.safeParse(raw);
    if (parsed.success) {
      return new ApiClientError(response.status, parsed.data.error.code, parsed.data.error.message);
    }
  } catch {
    // Non-JSON error body
  }
  return new ApiClientError(
    response.status,
    'INTERNAL_ERROR',
    `Request failed with status ${response.status}.`,
  );
}

async function requestJson(
  url: string,
  init: RequestInit,
): Promise<{ status: number; data: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Unable to reach the Scripta server.');
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return { status: 204, data: null };
  }

  const data: unknown = await response.json();
  return { status: response.status, data };
}

export async function fetchNote(slug: string): Promise<GetNoteResponse | null> {
  try {
    const { data } = await requestJson(`/api/v1/notes/${encodeURIComponent(slug)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    return getNoteResponseSchema.parse(data);
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404 && err.code === 'NOTE_NOT_FOUND') {
      return null;
    }
    throw err;
  }
}

export async function createNoteApi(body: CreateNoteRequest): Promise<CreateNoteResponse> {
  const { data } = await requestJson('/api/v1/notes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  return createNoteResponseSchema.parse(data);
}

export async function updateNoteApi(
  slug: string,
  managementToken: string,
  body: UpdateNoteRequest,
): Promise<UpdateNoteResponse> {
  const { data } = await requestJson(`/api/v1/notes/${encodeURIComponent(slug)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${managementToken}`,
    },
    body: JSON.stringify(body),
  });
  return updateNoteResponseSchema.parse(data);
}

export async function updateNoteSettingsApi(
  slug: string,
  managementToken: string,
  body: UpdateSettingsRequest,
): Promise<UpdateSettingsResponse> {
  const { data } = await requestJson(`/api/v1/notes/${encodeURIComponent(slug)}/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${managementToken}`,
    },
    body: JSON.stringify(body),
  });
  return updateSettingsResponseSchema.parse(data);
}

export async function rotateManagementTokenApi(
  slug: string,
  managementToken: string,
  body: RotateTokenRequest,
): Promise<RotateTokenResponse> {
  const { data } = await requestJson(`/api/v1/notes/${encodeURIComponent(slug)}/token/rotate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${managementToken}`,
    },
    body: JSON.stringify(body),
  });
  return rotateTokenResponseSchema.parse(data);
}

export async function deleteNoteApi(slug: string, managementToken: string): Promise<void> {
  await requestJson(`/api/v1/notes/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${managementToken}`,
    },
  });
}

export async function submitAbuseReportApi(
  body: CreateReportRequest,
): Promise<CreateReportResponse> {
  const { data } = await requestJson('/api/v1/reports', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  return createReportResponseSchema.parse(data);
}
