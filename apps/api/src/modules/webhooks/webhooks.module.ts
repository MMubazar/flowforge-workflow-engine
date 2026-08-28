import { Module } from '@nestjs/common';
import { CredentialsCoreModule } from '../credentials/credentials-core.module';
import { LauncherModule } from '../launcher/launcher.module';
import { WorkflowsRepositoryModule } from '../workflows/workflows-repository.module';
import { WebhookTestRegistryService } from './webhook-test-registry.service';
import { WebhooksController } from './webhooks.controller';

/** API-process only: these are the platform's public HTTP entry points. */
@Module({
  imports: [WorkflowsRepositoryModule, LauncherModule, CredentialsCoreModule],
  controllers: [WebhooksController],
  providers: [WebhookTestRegistryService],
})
export class WebhooksModule {}
