import { Module } from '@nestjs/common';
import { AiCourseController, AiCourseService } from './ai-course.service.js';
import { AiHiringController, AiHiringService } from './ai-hiring.service.js';

@Module({
  controllers: [AiCourseController, AiHiringController],
  providers: [AiCourseService, AiHiringService],
  exports: [AiCourseService, AiHiringService],
})
export class AiModule {}
