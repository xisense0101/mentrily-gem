import { Module } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ZodValidationPipe } from 'nestjs-zod';
import { ApiAuthGuard } from './common/api-auth.guard.js';
import { HealthController } from './modules/health/health.controller.js';
import { FlagsService } from './modules/flags/flags.service.js';
import {
  CodeExecutionController,
  CodeExecutionService,
} from './modules/code-execution/code-execution.service.js';
import { OnlineCompilerCodeExecutionProvider } from './modules/code-execution/providers/onlinecompiler.provider.js';
import { Judge0CodeExecutionProvider } from './modules/code-execution/providers/judge0.provider.js';
import { PistonCodeExecutionProvider } from './modules/code-execution/providers/piston.provider.js';
import { FixtureCodeExecutionProvider } from './modules/code-execution/providers/fixture.provider.js';
import { LabsController, LabsService } from './modules/labs/labs.service.js';
import {
  ProctoringController,
  ProctoringPolicyService,
} from './modules/proctoring/proctoring.service.js';
import { AiCourseController, AiCourseService } from './modules/ai/ai-course.service.js';
import { AiHiringController, AiHiringService } from './modules/ai/ai-hiring.service.js';
import {
  IntegrationsController,
  IntegrationsService,
} from './modules/integrations/integrations.service.js';
import { EcosystemController, EcosystemService } from './modules/ecosystem/ecosystem.service.js';
import { McpController } from './modules/mcp/mcp.controller.js';
import { CommerceController, CommerceService } from './modules/commerce/commerce.service.js';

@Module({
  controllers: [
    HealthController,
    CodeExecutionController,
    LabsController,
    ProctoringController,
    AiCourseController,
    AiHiringController,
    IntegrationsController,
    EcosystemController,
    CommerceController,
    McpController,
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_GUARD, useClass: ApiAuthGuard },
    FlagsService,
    OnlineCompilerCodeExecutionProvider,
    Judge0CodeExecutionProvider,
    PistonCodeExecutionProvider,
    FixtureCodeExecutionProvider,
    CodeExecutionService,
    LabsService,
    ProctoringPolicyService,
    AiCourseService,
    AiHiringService,
    IntegrationsService,
    EcosystemService,
    CommerceService,
  ],
})
export class AppModule {}
