import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/api-auth.guard.js';

@ApiTags('Health')
@Controller('healthz')
export class HealthController {
  @Public()
  @Get()
  @ApiOperation({ summary: 'Service health check' })
  check() {
    return {
      status: 'ok',
      service: 'mentrily-api',
      timestamp: new Date().toISOString(),
    };
  }
}
