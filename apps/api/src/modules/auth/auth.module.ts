import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

/**
 * Global because the guards (registered app-wide) and the Socket.IO gateway all need
 * TokenService. The controller is only mounted in the API process; the worker imports the
 * module for token verification it does not currently use, but will when it emits
 * per-user audit events.
 */
@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordService, TokenService],
  exports: [AuthService, PasswordService, TokenService],
})
export class AuthModule {}
