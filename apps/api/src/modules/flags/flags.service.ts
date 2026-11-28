import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OpenFeature, type Client, type EvaluationDetails, type FlagValue, type Hook } from '@openfeature/server-sdk';
import { createConfidenceServerProvider } from '@spotify-confidence/openfeature-server-provider-local';
import { PostHog } from 'posthog-node';

/** OpenFeature hook bridging Spotify Confidence evaluations into PostHog funnel/replay cohorts. */
export function createPostHogBridgeHook(posthog: PostHog | null): Hook {
  return {
    after(hookContext, evaluationDetails: EvaluationDetails<FlagValue>) {
      if (!posthog || !hookContext.context.targetingKey) {
        return;
      }
      posthog.capture({
        distinctId: hookContext.context.targetingKey,
        event: '$feature_flag_called',
        properties: {
          $feature_flag: evaluationDetails.flagKey,
          $feature_flag_response: evaluationDetails.variant ?? evaluationDetails.value,
          confidence_reason: evaluationDetails.reason,
        },
      });
    },
  };
}

let globalBridgeRegistered = false;

@Injectable()
export class FlagsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FlagsService.name);
  private client: Client = OpenFeature.getClient('mentrily-api');
  private posthog: PostHog | null = null;
  private confidenceActive = false;

  async onModuleInit(): Promise<void> {
    const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
    const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com';
    if (token) {
      this.posthog = new PostHog(token, { host });
    }

    if (!globalBridgeRegistered) {
      OpenFeature.addHooks(createPostHogBridgeHook(this.posthog));
      globalBridgeRegistered = true;
    }

    const flagClientSecret = process.env.CONFIDENCE_FLAG_CLIENT_SECRET;
    const encryptionKey = process.env.CONFIDENCE_CLIENT_ENCRYPTION_KEY;
    if (!flagClientSecret || !encryptionKey || !/^[0-9a-f]{64}$/i.test(encryptionKey)) {
      this.logger.log('Confidence secrets missing or invalid 64-hex key; using OpenFeature defaults.');
      return;
    }

    try {
      const provider = createConfidenceServerProvider({
        flagClientSecret,
        encryptionKey,
      });
      await OpenFeature.setProviderAndWait(provider);
      this.client = OpenFeature.getClient('mentrily-api');
      this.confidenceActive = true;
    } catch (error) {
      this.logger.warn(`Failed to initialize Confidence WASM provider: ${(error as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await OpenFeature.close();
    await this.posthog?.shutdown();
  }

  getStatus() {
    return {
      confidenceWasmEnabled: this.confidenceActive,
      posthogBridgeEnabled: Boolean(this.posthog),
    };
  }

  async getBooleanFlag(
    key: string,
    defaultValue: boolean,
    targetingKey?: string,
    attributes?: Record<string, string | number | boolean>,
  ): Promise<boolean> {
    const context = {
      ...(targetingKey ? { targetingKey } : {}),
      ...(attributes ?? {}),
    };
    return this.client.getBooleanValue(key, defaultValue, context);
  }

  async getStringFlag(key: string, defaultValue: string, targetingKey?: string): Promise<string> {
    return this.client.getStringValue(key, defaultValue, targetingKey ? { targetingKey } : {});
  }
}
