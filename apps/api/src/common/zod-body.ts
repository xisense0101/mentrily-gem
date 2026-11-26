import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Validates inputs with Zod v4 and raises structured HTTP 400 rather than leaking 500 ZodErrors. */
export function parseWithBadRequest<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new BadRequestException({
      message: 'Validation failed',
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return result.data;
}
