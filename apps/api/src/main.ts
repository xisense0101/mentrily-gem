import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import helmet from '@fastify/helmet';

for (const candidate of ['.env', '../../.env']) {
  const fullPath = resolve(process.cwd(), candidate);
  if (existsSync(fullPath)) {
    process.loadEnvFile(fullPath);
  }
}
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { initObservability } from './instrument.js';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  initObservability();

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }),
    { rawBody: true },
  );

  const exposeDocs = process.env.NODE_ENV !== 'production' || process.env.ENABLE_OPENAPI_DOCS === 'true';

  await app.register(helmet, {
    contentSecurityPolicy: exposeDocs ? false : undefined,
  });

  const allowedOrigins = process.env.SITE_URL
    ? process.env.SITE_URL.split(',').map((origin) => origin.trim()).filter(Boolean)
    : process.env.NODE_ENV === 'production'
      ? false
      : 'http://localhost:3000';

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  if (exposeDocs) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Mentrily Gem Platform API')
      .setDescription('Vertical SaaS EdTech + HR Interview + Proctoring + MCP Platform API')
      .setVersion('0.1.0')
      .setOpenAPIVersion('3.1.0')
      .addBearerAuth()
      .build();

    const rawDocument = SwaggerModule.createDocument(app, swaggerConfig);
    const openApiDoc = cleanupOpenApiDoc(rawDocument, { version: '3.1' });

    SwaggerModule.setup('openapi', app, openApiDoc, {
      jsonDocumentUrl: 'openapi.json',
    });

    const scalarDocs = apiReference({
      url: '/openapi.json',
      withFastify: true,
    });

    app.use('/docs', scalarDocs);
    app.use('/reference', scalarDocs);
  }

  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
}

bootstrap();
