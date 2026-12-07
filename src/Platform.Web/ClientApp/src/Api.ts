/* eslint-disable */
/* tslint:disable */
// @ts-nocheck
/*
 * ---------------------------------------------------------------
 * ## THIS FILE WAS GENERATED VIA SWAGGER-TYPESCRIPT-API        ##
 * ##                                                           ##
 * ## AUTHOR: acacode                                           ##
 * ## SOURCE: https://github.com/acacode/swagger-typescript-api ##
 * ---------------------------------------------------------------
 */

export enum CaptchaProvider {
  None = "None",
  HashPow = "HashPow",
  CloudflareTurnstile = "CloudflareTurnstile",
}

/** Task execution status */
export enum TaskStatus {
  Success = "Success",
  Failed = "Failed",
  Duplicate = "Duplicate",
  Denied = "Denied",
  NotFound = "NotFound",
  Exit = "Exit",
  Unhealthy = "Unhealthy",
  Degraded = "Degraded",
  Pending = "Pending",
}

/** Built-in account types. */
export enum Role {
  User = "User",
  Admin = "Admin",
}

/** Login response status */
export enum RegisterStatus {
  LoggedIn = "LoggedIn",
  AdminConfirmationRequired = "AdminConfirmationRequired",
  EmailConfirmationRequired = "EmailConfirmationRequired",
}

/** Request response */
export interface RequestResponseOfRegisterStatus {
  /** Response message */
  title?: string;
  /** Data */
  data?: RegisterStatus;
  /**
   * Status code
   * @format int32
   */
  status?: number;
}

/** Request response */
export interface RequestResponse {
  /** Response message */
  title?: string;
  /**
   * Status code
   * @format int32
   */
  status?: number;
}

/** Account registration */
export type RegisterModel = ModelWithCaptcha & {
  /**
   * Username
   * @minLength 3
   * @maxLength 15
   */
  userName: string;
  /**
   * Password
   * @minLength 1
   */
  password: string;
  /**
   * Email
   * @format email
   * @minLength 1
   */
  email: string;
};

export interface ModelWithCaptcha {
  /** Captcha Challenge */
  challenge?: string | null;
}

/** Account recovery */
export type RecoveryModel = ModelWithCaptcha & {
  /**
   * User email
   * @format email
   * @minLength 1
   */
  email: string;
};

/** Account password reset */
export interface PasswordResetModel {
  /**
   * Password
   * @minLength 1
   */
  password: string;
  /**
   * Email
   * @minLength 1
   */
  email: string;
  /**
   * Base64 formatted token received via email
   * @minLength 1
   */
  rToken: string;
}

/** Account verification */
export interface AccountVerifyModel {
  /**
   * Base64 formatted token received via email
   * @minLength 1
   */
  token: string;
  /**
   * Base64 formatted user email
   * @minLength 1
   */
  email: string;
}

/** Login */
export type LoginModel = ModelWithCaptcha & {
  /**
   * Username or email
   * @minLength 1
   */
  userName: string;
  /**
   * Password
   * @minLength 1
   */
  password: string;
};

/** Basic account information update */
export interface ProfileUpdateModel {
  /**
   * Username
   * @minLength 3
   * @maxLength 15
   */
  userName?: string | null;
  /**
   * Description
   * @maxLength 128
   */
  bio?: string | null;
  /**
   * Phone number
   * @format phone
   */
  phone?: string | null;
  /**
   * Real name
   * @maxLength 128
   */
  realName?: string | null;
}

/** Password change */
export interface PasswordChangeModel {
  /**
   * Old password
   * @minLength 6
   */
  old: string;
  /**
   * New password
   * @minLength 6
   */
  new: string;
}

/** Request response */
export interface RequestResponseOfBoolean {
  /** Response message */
  title?: string;
  /** Data */
  data?: boolean;
  /**
   * Status code
   * @format int32
   */
  status?: number;
}

/** Email change */
export interface MailChangeModel {
  /**
   * New email
   * @format email
   * @minLength 1
   */
  newMail: string;
}

/** Basic account information */
export interface ProfileUserInfoModel {
  /**
   * User ID
   * @format guid
   */
  userId?: string;
  /** Built-in account type. */
  role?: Role;
  /** Business permissions granted to the signed-in standard account. */
  permissions?: string[];
  /** Username */
  userName?: string | null;
  /** Email */
  email?: string | null;
  /** Bio */
  bio?: string | null;
  /** Phone number */
  phone?: string | null;
  /** Real name */
  realName?: string | null;
  /** Avatar URL */
  avatar?: string | null;
  isBuiltInAdministrator?: boolean;
}

/** Global configuration update */
export interface ConfigEditModel {
  /** User policy */
  accountPolicy?: AccountPolicy | null;
  /** Global configuration */
  globalConfig?: GlobalConfig | null;
}

/** Account policy */
export interface AccountPolicy {
  /** Allow user registration */
  allowRegister?: boolean;
  /** Activate account upon registration */
  activeOnRegister?: boolean;
  /** Use captcha verification */
  useCaptcha?: boolean;
  /** Email confirmation required for registration, email change, and password recovery */
  emailConfirmationRequired?: boolean;
  /** Email domain list, separated by commas */
  emailDomainList?: string;
}

/** Global settings */
export interface GlobalConfig {
  /** Platform prefix name */
  title?: string;
  /** Platform slogan */
  slogan?: string;
  /** Site description information */
  description?: string | null;
  /** Footer information */
  footerInfo?: string | null;
  /** Custom theme color */
  customTheme?: string | null;
  /** Use asymmetric encryption for API requests */
  apiEncryption?: boolean;
  /** Platform logo hash */
  logoHash?: string | null;
  /** Platform favicon hash */
  faviconHash?: string | null;
}

/** List response */
export interface ArrayResponseOfUserInfoModel {
  /** Data */
  data: UserInfoModel[];
  /**
   * Data length
   * @format int32
   */
  length: number;
  /**
   * Total length
   * @format int32
   */
  total?: number;
}

/** User information (Admin) */
export interface UserInfoModel {
  /**
   * User ID
   * @format guid
   */
  id?: string | null;
  /** Username */
  userName?: string | null;
  /** Real name */
  realName?: string | null;
  /** Position or job title. */
  position?: string | null;
  /** Contact phone number */
  phone?: string | null;
  /** Bio */
  bio?: string | null;
  /**
   * Registration time
   * @format uint64
   */
  registerTimeUtc?: number;
  /**
   * Last visit time
   * @format uint64
   */
  lastVisitedUtc?: number;
  /** Last visit IP */
  ip?: string;
  /** Email */
  email?: string | null;
  /** Avatar URL */
  avatar?: string | null;
  /**
   * Primary department ID. Null means unassigned.
   * @format guid
   */
  primaryDepartmentId?: string | null;
  /** User role */
  role?: Role | null;
  /** Whether the email is confirmed */
  emailConfirmed?: boolean | null;
  active?: boolean;
  isBuiltInAdministrator?: boolean;
}

/** Batch user creation (Admin) */
export interface UserCreateModel {
  /**
   * Username
   * @minLength 3
   * @maxLength 15
   */
  userName: string;
  /**
   * Password
   * @minLength 1
   */
  password: string;
  /**
   * Email
   * @format email
   * @minLength 1
   */
  email: string;
  /**
   * Real name
   * @maxLength 128
   */
  realName?: string | null;
  /**
   * Position or job title.
   * @maxLength 64
   */
  position?: string | null;
  /**
   * Contact phone number
   * @format phone
   */
  phone?: string | null;
  /**
   * Primary department ID. Null means unassigned.
   * @format guid
   */
  primaryDepartmentId?: string | null;
  /** Initial system role. */
  role?: Role;
  /** Whether the account is activated immediately. Defaults to true. */
  active?: boolean;
}

/** User information modification (Admin) */
export interface AdminUserInfoModel {
  /**
   * Username
   * @minLength 3
   * @maxLength 15
   */
  userName?: string | null;
  /**
   * Email
   * @format email
   */
  email?: string | null;
  /**
   * Signature
   * @maxLength 128
   */
  bio?: string | null;
  /**
   * Phone number
   * @format phone
   */
  phone?: string | null;
  /**
   * Real name
   * @maxLength 128
   */
  realName?: string | null;
  /**
   * Position or job title.
   * @maxLength 64
   */
  position?: string | null;
  /**
   * Primary department ID. Sending null explicitly clears the assignment;
   * omitting this property preserves the current assignment.
   * @format guid
   */
  primaryDepartmentId?: string | null;
  /** Approve or deactivate the account */
  active?: boolean | null;
  /** User role */
  role?: Role | null;
}

/** Log information (Admin) */
export interface LogMessageModel {
  /**
   * Log time
   * @format uint64
   */
  time?: number;
  /** Username */
  name?: string | null;
  level?: string | null;
  /** IP address */
  ip?: string | null;
  /** Log message */
  msg?: string | null;
  /** Task status */
  status?: TaskStatus | null;
}

/** List response */
export interface ArrayResponseOfLocalFile {
  /** Data */
  data: LocalFile[];
  /**
   * Data length
   * @format int32
   */
  length: number;
  /**
   * Total length
   * @format int32
   */
  total?: number;
}

export interface LocalFile {
  /**
   * File hash
   * @maxLength 64
   */
  hash?: string;
  /**
   * File name
   * @minLength 1
   */
  name: string;
}

/** This record represents the response for an API token request. */
export interface ApiTokenResponse {
  token?: string;
  /** Represents an API token for programmatic access. */
  info?: ApiToken;
}

/** Represents an API token for programmatic access. */
export interface ApiToken {
  /**
   * The unique identifier for the token, also used as the JWT ID (jti).
   * @format guid
   */
  id?: string;
  /**
   * A user-friendly name for the token to identify its purpose.
   * @minLength 1
   * @maxLength 128
   */
  name: string;
  /**
   * The ID of the user who created the token.
   * @format guid
   * @minLength 1
   */
  creatorId: string;
  /**
   * The timestamp when the token was created.
   * @format uint64
   */
  createdAt: number;
  /**
   * The timestamp when the token expires. A null value means it never expires.
   * @format uint64
   */
  expiresAt?: number | null;
  /**
   * The timestamp when the token was last used.
   * @format uint64
   */
  lastUsedAt?: number | null;
  /** Indicates whether the token has been revoked. */
  isRevoked: boolean;
  /** The name of the user who created the token. */
  creator?: string | null;
}

/** API token creation model. */
export interface ApiTokenCreateModel {
  /**
   * The user-friendly name for the token to identify its purpose.
   * @minLength 1
   * @maxLength 128
   */
  name: string;
  /** The duration for which the token will be valid, in days. */
  expiresIn?: number | null;
}

export interface ProblemDetails {
  type?: string | null;
  title?: string | null;
  /** @format int32 */
  status?: number | null;
  detail?: string | null;
  instance?: string | null;
  [key: string]: any;
}

/** Department list item. The client builds the tree from ParentId. */
export type RoleAssignmentTarget = "users" | "departments";

export interface RoleAssignmentModel {
  direct: string[];
  inherited: string[];
  groups?: string[] | null;
}

export interface RoleGroupModel {
  id: string;
  name: string;
  parentId?: string | null;
  memberCount?: number;
}

export interface BusinessRoleEditModel {
  name: string;
  permissions: string[];
  groupId?: string | null;
}

export interface BusinessRoleModel extends BusinessRoleEditModel {
  id: string;
}

export interface DepartmentModel {
  /**
   * @format guid
   * @minLength 1
   */
  id: string;
  /** @minLength 1 */
  name: string;
  /** @format guid */
  parentId?: string | null;
  /** @format guid */
  leaderId?: string | null;
  leaderName?: string | null;
  leaderUserName?: string | null;
  /** @format int32 */
  sortOrder: number;
  /** @format int32 */
  memberCount: number;
  /** @format uint64 */
  createdAtUtc: number;
  /** @format uint64 */
  updatedAtUtc: number;
}

/** Department creation and update payload. */
export interface DepartmentEditModel {
  /**
   * Department name.
   * @minLength 1
   * @maxLength 64
   */
  name: string;
  /**
   * Parent department ID. Null places a regular department under headquarters.
   * Headquarters itself must have a null parent.
   * @format guid
   */
  parentId?: string | null;
  /**
   * Optional department leader user ID.
   * @format guid
   */
  leaderId?: string | null;
  /**
   * Display order among siblings.
   * @format int32
   */
  sortOrder?: number;
}

/** Post item (Edit) */
export interface PostEditModel {
  /**
   * Post title
   * @maxLength 50
   */
  title?: string | null;
  /** Post summary */
  summary?: string | null;
  /** Post content */
  content?: string | null;
  /** Post tags */
  tags?: string[] | null;
  /** Is pinned */
  isPinned?: boolean | null;
}

/** Post details */
export interface PostDetailModel {
  /**
   * Post ID
   * @minLength 1
   */
  id: string;
  /**
   * Post title
   * @minLength 1
   */
  title: string;
  /**
   * Post summary
   * @minLength 1
   */
  summary: string;
  /**
   * Post content
   * @minLength 1
   */
  content: string;
  /** Is pinned */
  isPinned: boolean;
  /** Post tags */
  tags?: string[] | null;
  /** Author avatar */
  authorAvatar?: string | null;
  /** Author name */
  authorName?: string | null;
  /**
   * Publish time
   * @format uint64
   */
  time: number;
}

/** Post information */
export interface PostInfoModel {
  /**
   * Post ID
   * @minLength 1
   */
  id: string;
  /**
   * Post title
   * @minLength 1
   */
  title: string;
  /**
   * Post summary
   * @minLength 1
   */
  summary: string;
  /** Is pinned */
  isPinned: boolean;
  /** Post tags */
  tags?: string[] | null;
  /** Author avatar */
  authorAvatar?: string | null;
  /** Author name */
  authorName?: string | null;
  /**
   * Update time
   * @format uint64
   */
  time: number;
}

/** Client configuration */
export interface ClientConfig {
  /** Platform prefix name */
  title?: string;
  /** Platform slogan */
  slogan?: string;
  /** Footer information */
  footerInfo?: string | null;
  /** Custom theme color */
  customTheme?: string | null;
  /** The public key used for API requests */
  apiPublicKey?: string | null;
  /** Platform logo URL */
  logoUrl?: string | null;
}

/** Client CAPTCHA information */
export interface ClientCaptchaInfoModel {
  /** Captcha Provider Type */
  type?: CaptchaProvider;
  /** Site Key */
  siteKey?: string;
}

/** Hash Pow verification */
export interface HashPowChallenge {
  /** Challenge ID */
  id?: string;
  /** Verification challenge */
  challenge?: string;
  /**
   * Difficulty coefficient
   * @format int32
   */
  difficulty?: number;
}

/** Request token for passkey operations */
export interface PasskeyAntiforgeryModel {
  /** Send in the X-CSRF-TOKEN header together with the matching antiforgery cookie */
  token: string;
}

/** WebAuthn credential returned by the browser */
export interface PasskeyCredentialModel {
  /**
   * Serialized public-key credential with base64url-encoded binary fields
   * @minLength 1
   * @maxLength 65536
   */
  credentialJson: string;
}

/** Public metadata for a registered passkey. Credential material is never returned. */
export interface PasskeyModel {
  /** Base64url-encoded credential ID */
  credentialId: string;
  /** User-assigned passkey name */
  name?: string | null;
  /**
   * Creation time
   * @format uint64
   */
  createdAt?: number;
}

/** Current password confirmation for passkey registration */
export interface PasskeyCreationModel {
  /**
   * Current password, encrypted when API encryption is enabled
   * @minLength 1
   */
  password: string;
}

/** A new passkey and its user-assigned name */
export type PasskeyRegistrationModel = PasskeyCredentialModel & {
  /**
   * Passkey name
   * @minLength 1
   * @maxLength 100
   */
  name: string;
};

/** Update a passkey's display name */
export interface PasskeyRenameModel {
  /**
   * New passkey name
   * @minLength 1
   * @maxLength 100
   */
  name: string;
}

import { apiLanguage } from "@Utils/I18n";
import type {
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  HeadersDefaults,
  ResponseType,
} from "axios";
import axios from "axios";

export type QueryParamsType = Record<string | number, any>;

export interface FullRequestParams
  extends Omit<AxiosRequestConfig, "data" | "params" | "url" | "responseType"> {
  /** set parameter to `true` for call `securityWorker` for this request */
  secure?: boolean;
  /** request path */
  path: string;
  /** content type of request body */
  type?: ContentType;
  /** query params */
  query?: QueryParamsType;
  /** format of response (i.e. response.json() -> format: "json") */
  format?: ResponseType;
  /** request body */
  body?: unknown;
}

export type RequestParams = Omit<
  FullRequestParams,
  "body" | "method" | "query" | "path"
>;

export interface ApiConfig<SecurityDataType = unknown>
  extends Omit<AxiosRequestConfig, "data" | "cancelToken"> {
  securityWorker?: (
    securityData: SecurityDataType | null,
  ) => Promise<AxiosRequestConfig | void> | AxiosRequestConfig | void;
  secure?: boolean;
  format?: ResponseType;
}

export enum ContentType {
  Json = "application/json",
  FormData = "multipart/form-data",
  UrlEncoded = "application/x-www-form-urlencoded",
  Text = "text/plain",
}

export class HttpClient<SecurityDataType = unknown> {
  public instance: AxiosInstance;
  private securityData: SecurityDataType | null = null;
  private securityWorker?: ApiConfig<SecurityDataType>["securityWorker"];
  private secure?: boolean;
  private format?: ResponseType;

  constructor({
    securityWorker,
    secure,
    format,
    ...axiosConfig
  }: ApiConfig<SecurityDataType> = {}) {
    this.instance = axios.create({
      ...axiosConfig,
      baseURL: axiosConfig.baseURL || "",
    });
    this.secure = secure;
    this.format = format;
    this.securityWorker = securityWorker;
  }

  public setSecurityData = (data: SecurityDataType | null) => {
    this.securityData = data;
  };

  protected mergeRequestParams(
    params1: AxiosRequestConfig,
    params2?: AxiosRequestConfig,
  ): AxiosRequestConfig {
    const method = params1.method || (params2 && params2.method);

    return {
      ...this.instance.defaults,
      ...params1,
      ...params2,
      headers: {
        ...(method &&
          this.instance.defaults.headers[
            method.toLowerCase() as keyof HeadersDefaults
          ]),
        ...params1.headers,
        ...(params2 && params2.headers),
      },
    };
  }

  protected stringifyFormItem(formItem: unknown) {
    if (typeof formItem === "object" && formItem !== null) {
      return JSON.stringify(formItem);
    } else {
      return `${formItem}`;
    }
  }

  protected createFormData(input: Record<string, unknown>): FormData {
    return Object.keys(input || {}).reduce((formData, key) => {
      const property = input[key];
      const propertyContent: any[] =
        property instanceof Array ? property : [property];

      for (const formItem of propertyContent) {
        const isFileType = formItem instanceof Blob || formItem instanceof File;
        formData.append(
          key,
          isFileType ? formItem : this.stringifyFormItem(formItem),
        );
      }

      return formData;
    }, new FormData());
  }

  public request = async <T = any, _E = any>({
    secure,
    path,
    type,
    query,
    format,
    body,
    ...params
  }: FullRequestParams): Promise<AxiosResponse<T>> => {
    const secureParams =
      ((typeof secure === "boolean" ? secure : this.secure) &&
        this.securityWorker &&
        (await this.securityWorker(this.securityData))) ||
      {};
    const requestParams = this.mergeRequestParams(params, secureParams);
    const responseFormat = format || this.format || undefined;

    if (
      type === ContentType.FormData &&
      body &&
      body !== null &&
      typeof body === "object"
    ) {
      body = this.createFormData(body as Record<string, unknown>);
    }

    if (
      type === ContentType.Text &&
      body &&
      body !== null &&
      typeof body !== "string"
    ) {
      body = JSON.stringify(body);
    }

    return this.instance.request({
      ...requestParams,
      headers: {
        ...requestParams.headers,
        ...(type && type !== ContentType.FormData
          ? { "Content-Type": type }
          : {}),
        "Accept-Language": apiLanguage,
      },
      params: query,
      responseType: responseFormat,
      data: body,
      url: path,
    });
  };
}

import useSWR, { MutatorOptions, SWRConfiguration, mutate } from "swr";

/**
 * @title Platform Server API
 * @version v1
 *
 * Platform Server API Document
 */
export class Api<
  SecurityDataType extends unknown,
> extends HttpClient<SecurityDataType> {
  account = {
    /**
     * @description Use this API to update user's avatar. User permissions required.
     *
     * @tags Account
     * @name AccountAvatar
     * @summary Update user avatar
     * @request PUT:/api/account/avatar
     */
    accountAvatar: (
      data: {
        /** @format binary */
        file?: File | null;
      },
      params: RequestParams = {},
    ) =>
      this.request<string, RequestResponse>({
        path: `/api/account/avatar`,
        method: "PUT",
        body: data,
        type: ContentType.FormData,
        format: "json",
        ...params,
      }),

    /**
     * @description Use this API to change user's email. User permissions required. Email URL: /confirm
     *
     * @tags Account
     * @name AccountChangeEmail
     * @summary User email change
     * @request PUT:/api/account/changeemail
     */
    accountChangeEmail: (data: MailChangeModel, params: RequestParams = {}) =>
      this.request<RequestResponseOfBoolean, RequestResponse>({
        path: `/api/account/changeemail`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * @description Use this API to change user's password. User permissions required.
     *
     * @tags Account
     * @name AccountChangePassword
     * @summary User password change
     * @request PUT:/api/account/changepassword
     */
    accountChangePassword: (
      data: PasswordChangeModel,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/api/account/changepassword`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to log in to the account.
     *
     * @tags Account
     * @name AccountLogIn
     * @summary User login
     * @request POST:/api/account/login
     */
    accountLogIn: (data: LoginModel, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/account/login`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to log out of the account. User permissions required.
     *
     * @tags Account
     * @name AccountLogOut
     * @summary User logout
     * @request POST:/api/account/logout
     */
    accountLogOut: (params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/account/logout`,
        method: "POST",
        ...params,
      }),

    /**
     * @description Use this API to confirm email change. Email verification code required. User permissions required.
     *
     * @tags Account
     * @name AccountMailChangeConfirm
     * @summary User email change confirmation
     * @request POST:/api/account/mailchangeconfirm
     */
    accountMailChangeConfirm: (
      data: AccountVerifyModel,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/api/account/mailchangeconfirm`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to reset the password. Email verification code is required.
     *
     * @tags Account
     * @name AccountPasswordReset
     * @summary User password reset
     * @request POST:/api/account/passwordreset
     */
    accountPasswordReset: (
      data: PasswordResetModel,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/api/account/passwordreset`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to get user information. User permissions required.
     *
     * @tags Account
     * @name AccountProfile
     * @summary Get user information
     * @request GET:/api/account/profile
     */
    accountProfile: (params: RequestParams = {}) =>
      this.request<ProfileUserInfoModel, RequestResponse>({
        path: `/api/account/profile`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useAccountProfile: (options?: SWRConfiguration, doFetch: boolean = true) =>
      useSWR<ProfileUserInfoModel, RequestResponse>(
        doFetch ? `/api/account/profile` : null,
        options,
      ),

    mutateAccountProfile: (
      data?: ProfileUserInfoModel | Promise<ProfileUserInfoModel>,
      options?: MutatorOptions,
    ) => mutate<ProfileUserInfoModel>(`/api/account/profile`, data, options),

    /**
     * @description Use this API to request password recovery. Sends an email to the user. Email URL: /reset
     *
     * @tags Account
     * @name AccountRecovery
     * @summary User password recovery request
     * @request POST:/api/account/recovery
     */
    accountRecovery: (data: RecoveryModel, params: RequestParams = {}) =>
      this.request<RequestResponse, RequestResponse>({
        path: `/api/account/recovery`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * @description Use this API to register a new user. In development environment, no verification. Email URL: /verify
     *
     * @tags Account
     * @name AccountRegister
     * @summary User registration
     * @request POST:/api/account/register
     */
    accountRegister: (data: RegisterModel, params: RequestParams = {}) =>
      this.request<RequestResponseOfRegisterStatus, RequestResponse>({
        path: `/api/account/register`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * @description Use this API to update username and description. User permissions required.
     *
     * @tags Account
     * @name AccountUpdate
     * @summary User data update
     * @request PUT:/api/account/update
     */
    accountUpdate: (data: ProfileUpdateModel, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/account/update`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to confirm email using the verification code.
     *
     * @tags Account
     * @name AccountVerify
     * @summary User email confirmation
     * @request POST:/api/account/verify
     */
    accountVerify: (data: AccountVerifyModel, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/account/verify`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),
  };
  admin = {
    useAdminRoleGroups: (options?: SWRConfiguration, enabled = true) =>
      useSWR<RoleGroupModel[], RequestResponse>(enabled ? `/api/admin/role-groups` : null, options),

    adminSaveRoleGroup: (data: Omit<RoleGroupModel, 'id' | 'memberCount'>, id?: string) =>
      this.request<RoleGroupModel, RequestResponse>({
        path: id ? `/api/admin/role-groups/${encodeURIComponent(id)}` : `/api/admin/role-groups`,
        method: id ? "PUT" : "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
      }),

    adminDeleteRoleGroup: (id: string) =>
      this.request<void, RequestResponse>({ path: `/api/admin/role-groups/${encodeURIComponent(id)}`, method: "DELETE" }),

    adminSetUserRoleGroup: (userId: string, groupId: string, assigned: boolean) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/role-groups/users/${encodeURIComponent(userId)}/${encodeURIComponent(groupId)}`,
        method: assigned ? "PUT" : "DELETE",
      }),

    useAdminRoleAssignment: (target: RoleAssignmentTarget, id: string, options?: SWRConfiguration) =>
      useSWR<RoleAssignmentModel, RequestResponse>(`/api/admin/roles/${target}/${encodeURIComponent(id)}/assignment`, options),

    adminSetRoleAssignment: (target: RoleAssignmentTarget, id: string, roleId: string, assigned: boolean) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/roles/${target}/${encodeURIComponent(id)}/${encodeURIComponent(roleId)}`,
        method: assigned ? "PUT" : "DELETE",
      }),

    useAdminRoles: (options?: SWRConfiguration) =>
      useSWR<BusinessRoleModel[], RequestResponse>(`/api/admin/roles`, options),

    adminSaveRole: (data: BusinessRoleEditModel, id?: string) =>
      this.request<BusinessRoleModel, RequestResponse>({
        path: id ? `/api/admin/roles/${encodeURIComponent(id)}` : `/api/admin/roles`,
        method: id ? "PUT" : "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
      }),

    adminDeleteRole: (id: string) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/roles/${encodeURIComponent(id)}`,
        method: "DELETE",
      }),

    /** List all built-in permission codes. */
    useAdminPermissions: (options?: SWRConfiguration) =>
      useSWR<string[], RequestResponse>(`/api/admin/roles/permissions`, options),

    /**
     * @description Use this API to add users in batch, requires Admin permission
     *
     * @tags Admin
     * @name AdminAddUsers
     * @summary Add users in batch
     * @request POST:/api/admin/users
     */
    adminAddUsers: (data: UserCreateModel[], params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/users`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to delete user, requires Admin permission
     *
     * @tags Admin
     * @name AdminDeleteUser
     * @summary Delete user
     * @request DELETE:/api/admin/users/{userid}
     */
    adminDeleteUser: (userid: string, params: RequestParams = {}) =>
      this.request<string, RequestResponse>({
        path: `/api/admin/users/${userid}`,
        method: "DELETE",
        format: "json",
        ...params,
      }),

    /**
     * @description Use this API to get all files, requires Admin permission
     *
     * @tags Admin
     * @name AdminFiles
     * @summary Get all files
     * @request GET:/api/admin/files
     */
    adminFiles: (
      query?: {
        /**
         * @format int32
         * @min 0
         * @max 500
         * @default 50
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<ArrayResponseOfLocalFile, RequestResponse>({
        path: `/api/admin/files`,
        method: "GET",
        query: query,
        format: "json",
        ...params,
      }),
    useAdminFiles: (
      query?: {
        /**
         * @format int32
         * @min 0
         * @max 500
         * @default 50
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
      },
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<ArrayResponseOfLocalFile, RequestResponse>(
        doFetch ? [`/api/admin/files`, query] : null,
        options,
      ),

    mutateAdminFiles: (
      query?: {
        /**
         * @format int32
         * @min 0
         * @max 500
         * @default 50
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
      },
      data?: ArrayResponseOfLocalFile | Promise<ArrayResponseOfLocalFile>,
      options?: MutatorOptions,
    ) =>
      mutate<ArrayResponseOfLocalFile>(
        [`/api/admin/files`, query],
        data,
        options,
      ),

    /**
     * @description Use this API to get global settings, requires Admin permission
     *
     * @tags Admin
     * @name AdminGetConfigs
     * @summary Get configuration
     * @request GET:/api/admin/config
     */
    adminGetConfigs: (params: RequestParams = {}) =>
      this.request<ConfigEditModel, RequestResponse>({
        path: `/api/admin/config`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useAdminGetConfigs: (options?: SWRConfiguration, doFetch: boolean = true) =>
      useSWR<ConfigEditModel, RequestResponse>(
        doFetch ? `/api/admin/config` : null,
        options,
      ),

    mutateAdminGetConfigs: (
      data?: ConfigEditModel | Promise<ConfigEditModel>,
      options?: MutatorOptions,
    ) => mutate<ConfigEditModel>(`/api/admin/config`, data, options),

    /**
     * @description Use this API to get all logs, requires Admin permission
     *
     * @tags Admin
     * @name AdminLogs
     * @summary Get all logs
     * @request GET:/api/admin/logs
     */
    adminLogs: (
      query?: {
        /** @default "All" */
        level?: string | null;
        /**
         * @format int32
         * @min 0
         * @max 1000
         * @default 50
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
      },
      params: RequestParams = {},
    ) =>
      this.request<LogMessageModel[], RequestResponse>({
        path: `/api/admin/logs`,
        method: "GET",
        query: query,
        format: "json",
        ...params,
      }),
    useAdminLogs: (
      query?: {
        /** @default "All" */
        level?: string | null;
        /**
         * @format int32
         * @min 0
         * @max 1000
         * @default 50
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
      },
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<LogMessageModel[], RequestResponse>(
        doFetch ? [`/api/admin/logs`, query] : null,
        options,
      ),

    mutateAdminLogs: (
      query?: {
        /** @default "All" */
        level?: string | null;
        /**
         * @format int32
         * @min 0
         * @max 1000
         * @default 50
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
      },
      data?: LogMessageModel[] | Promise<LogMessageModel[]>,
      options?: MutatorOptions,
    ) => mutate<LogMessageModel[]>([`/api/admin/logs`, query], data, options),

    /**
     * @description Use this API to reset the platform Logo, requires Admin permission
     *
     * @tags Admin
     * @name AdminResetLogo
     * @summary Reset platform Logo
     * @request DELETE:/api/admin/config/logo
     */
    adminResetLogo: (params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/config/logo`,
        method: "DELETE",
        ...params,
      }),

    /**
     * @description Use this API to reset user password, requires Admin permission
     *
     * @tags Admin
     * @name AdminResetPassword
     * @summary Reset user password
     * @request DELETE:/api/admin/users/{userid}/password
     */
    adminResetPassword: (userid: string, params: RequestParams = {}) =>
      this.request<string, RequestResponse>({
        path: `/api/admin/users/${userid}/password`,
        method: "DELETE",
        format: "json",
        ...params,
      }),

    /**
     * @description Requires Admin permission. Omit the hint to get the first 30 users.
     *
     * @tags Admin
     * @name AdminSearchUsers
     * @summary Search users
     * @request POST:/api/admin/users/search
     */
    adminSearchUsers: (
      query?: {
        hint?: string;
      },
      params: RequestParams = {},
    ) =>
      this.request<ArrayResponseOfUserInfoModel, RequestResponse>({
        path: `/api/admin/users/search`,
        method: "POST",
        query: query,
        format: "json",
        ...params,
      }),

    /**
     * @description Use this API to change global settings, requires Admin permission
     *
     * @tags Admin
     * @name AdminUpdateConfigs
     * @summary Change configuration
     * @request PUT:/api/admin/config
     */
    adminUpdateConfigs: (data: ConfigEditModel, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/config`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to change the platform Logo, requires Admin permission
     *
     * @tags Admin
     * @name AdminUpdateLogo
     * @summary Change platform Logo
     * @request POST:/api/admin/config/logo
     */
    adminUpdateLogo: (
      data: {
        /** @format binary */
        file?: File | null;
      },
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/config/logo`,
        method: "POST",
        body: data,
        type: ContentType.FormData,
        ...params,
      }),

    /**
     * @description Use this API to modify user information, requires Admin permission
     *
     * @tags Admin
     * @name AdminUpdateUserInfo
     * @summary Modify user information
     * @request PUT:/api/admin/users/{userid}
     */
    adminUpdateUserInfo: (
      userid: string,
      data: AdminUserInfoModel,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/users/${userid}`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Use this API to get user information, requires Admin permission
     *
     * @tags Admin
     * @name AdminUserInfo
     * @summary Get user information
     * @request GET:/api/admin/users/{userid}
     */
    adminUserInfo: (userid: string, params: RequestParams = {}) =>
      this.request<ProfileUserInfoModel, RequestResponse>({
        path: `/api/admin/users/${userid}`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useAdminUserInfo: (
      userid: string,
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<ProfileUserInfoModel, RequestResponse>(
        doFetch ? `/api/admin/users/${userid}` : null,
        options,
      ),

    mutateAdminUserInfo: (
      userid: string,
      data?: ProfileUserInfoModel | Promise<ProfileUserInfoModel>,
      options?: MutatorOptions,
    ) =>
      mutate<ProfileUserInfoModel>(`/api/admin/users/${userid}`, data, options),

    /**
     * @description Use this API to get all users, requires Admin permission
     *
     * @tags Admin
     * @name AdminUsers
     * @summary Get all users
     * @request GET:/api/admin/users
     */
    adminUsers: (
      query?: {
        /**
         * @format int32
         * @min 0
         * @max 500
         * @default 100
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
        keyword?: string | null;
        /** @format guid */
        departmentId?: string | null;
        /** @default true */
        includeChildren?: boolean;
        /** @default false */
        unassigned?: boolean;
        active?: boolean | null;
      },
      params: RequestParams = {},
    ) =>
      this.request<ArrayResponseOfUserInfoModel, RequestResponse>({
        path: `/api/admin/users`,
        method: "GET",
        query: query,
        format: "json",
        ...params,
      }),
    useAdminUsers: (
      query?: {
        /**
         * @format int32
         * @min 0
         * @max 500
         * @default 100
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
        keyword?: string | null;
        /** @format guid */
        departmentId?: string | null;
        /** @default true */
        includeChildren?: boolean;
        /** @default false */
        unassigned?: boolean;
        active?: boolean | null;
      },
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<ArrayResponseOfUserInfoModel, RequestResponse>(
        doFetch ? [`/api/admin/users`, query] : null,
        options,
      ),

    mutateAdminUsers: (
      query?: {
        /**
         * @format int32
         * @min 0
         * @max 500
         * @default 100
         */
        count?: number;
        /**
         * @format int32
         * @default 0
         */
        skip?: number;
        keyword?: string | null;
        /** @format guid */
        departmentId?: string | null;
        /** @default true */
        includeChildren?: boolean;
        /** @default false */
        unassigned?: boolean;
        active?: boolean | null;
      },
      data?:
        | ArrayResponseOfUserInfoModel
        | Promise<ArrayResponseOfUserInfoModel>,
      options?: MutatorOptions,
    ) =>
      mutate<ArrayResponseOfUserInfoModel>(
        [`/api/admin/users`, query],
        data,
        options,
      ),
  };
  apiToken = {
    /**
     * No description
     *
     * @tags ApiToken
     * @name ApiTokenGenerateToken
     * @summary Generates a new API token.
     * @request POST:/api/tokens
     */
    apiTokenGenerateToken: (
      data: ApiTokenCreateModel,
      params: RequestParams = {},
    ) =>
      this.request<ApiTokenResponse, RequestResponse>({
        path: `/api/tokens`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * No description
     *
     * @tags ApiToken
     * @name ApiTokenListTokens
     * @summary Lists all API tokens.
     * @request GET:/api/tokens
     */
    apiTokenListTokens: (params: RequestParams = {}) =>
      this.request<ApiToken[], RequestResponse>({
        path: `/api/tokens`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useApiTokenListTokens: (
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<ApiToken[], RequestResponse>(
        doFetch ? `/api/tokens` : null,
        options,
      ),

    mutateApiTokenListTokens: (
      data?: ApiToken[] | Promise<ApiToken[]>,
      options?: MutatorOptions,
    ) => mutate<ApiToken[]>(`/api/tokens`, data, options),

    /**
     * No description
     *
     * @tags ApiToken
     * @name ApiTokenRestoreToken
     * @summary Restores an API token.
     * @request POST:/api/tokens/{id}/restore
     */
    apiTokenRestoreToken: (id: string, params: RequestParams = {}) =>
      this.request<void, RequestResponse | ProblemDetails>({
        path: `/api/tokens/${id}/restore`,
        method: "POST",
        ...params,
      }),

    /**
     * No description
     *
     * @tags ApiToken
     * @name ApiTokenRevokeToken
     * @summary Revokes an API token.
     * @request DELETE:/api/tokens/{id}
     */
    apiTokenRevokeToken: (
      id: string,
      query?: {
        /**
         * If true, the token will be deleted instead of just revoked.
         * @default false
         */
        delete?: boolean;
      },
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse | ProblemDetails>({
        path: `/api/tokens/${id}`,
        method: "DELETE",
        query: query,
        ...params,
      }),
  };
  assets = {
    /**
     * @description Delete a file by hash
     *
     * @tags Assets
     * @name AssetsDelete
     * @summary File deletion interface
     * @request DELETE:/api/assets/{hash}
     */
    assetsDelete: (hash: string, params: RequestParams = {}) =>
      this.request<void, RequestResponse | ProblemDetails>({
        path: `/api/assets/${hash}`,
        method: "DELETE",
        ...params,
      }),

    /**
     * @description Retrieve a file by hash, filename is not matched
     *
     * @tags Assets
     * @name AssetsGetFile
     * @summary File retrieval interface
     * @request GET:/assets/{hash}/{filename}
     */
    assetsGetFile: (
      hash: string,
      filename: string,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/assets/${hash}/${filename}`,
        method: "GET",
        ...params,
      }),

    /**
     * @description Upload one or more files
     *
     * @tags Assets
     * @name AssetsUpload
     * @summary File upload interface
     * @request POST:/api/assets
     */
    assetsUpload: (
      data: {
        files?: File[] | null;
      },
      query?: {
        /** Unified filename */
        filename?: string | null;
      },
      params: RequestParams = {},
    ) =>
      this.request<LocalFile[], RequestResponse>({
        path: `/api/assets`,
        method: "POST",
        query: query,
        body: data,
        type: ContentType.FormData,
        format: "json",
        ...params,
      }),
  };
  department = {
    /**
     * No description
     *
     * @tags Department
     * @name DepartmentCreate
     * @summary Create a department.
     * @request POST:/api/admin/departments
     */
    departmentCreate: (data: DepartmentEditModel, params: RequestParams = {}) =>
      this.request<DepartmentModel, RequestResponse>({
        path: `/api/admin/departments`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * No description
     *
     * @tags Department
     * @name DepartmentDelete
     * @summary Delete an empty leaf department.
     * @request DELETE:/api/admin/departments/{id}
     */
    departmentDelete: (id: string, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/admin/departments/${id}`,
        method: "DELETE",
        ...params,
      }),

    /**
     * No description
     *
     * @tags Department
     * @name DepartmentTree
     * @summary Get a flat department list with direct member counts. The client builds the tree from ParentId.
     * @request GET:/api/admin/departments/tree
     */
    departmentTree: (params: RequestParams = {}) =>
      this.request<DepartmentModel[], RequestResponse>({
        path: `/api/admin/departments/tree`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useDepartmentTree: (options?: SWRConfiguration, doFetch: boolean = true) =>
      useSWR<DepartmentModel[], RequestResponse>(
        doFetch ? `/api/admin/departments/tree` : null,
        options,
      ),

    mutateDepartmentTree: (
      data?: DepartmentModel[] | Promise<DepartmentModel[]>,
      options?: MutatorOptions,
    ) =>
      mutate<DepartmentModel[]>(`/api/admin/departments/tree`, data, options),

    /**
     * No description
     *
     * @tags Department
     * @name DepartmentUpdate
     * @summary Update a department, including its parent and leader.
     * @request PUT:/api/admin/departments/{id}
     */
    departmentUpdate: (
      id: string,
      data: DepartmentEditModel,
      params: RequestParams = {},
    ) =>
      this.request<DepartmentModel, RequestResponse>({
        path: `/api/admin/departments/${id}`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),
  };
  edit = {
    /**
     * @description Adding a post requires administrator privileges
     *
     * @tags Edit
     * @name EditAddPost
     * @summary Add Post
     * @request POST:/api/edit/posts
     */
    editAddPost: (data: PostEditModel, params: RequestParams = {}) =>
      this.request<string, RequestResponse>({
        path: `/api/edit/posts`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * @description Deleting a post requires administrator privileges
     *
     * @tags Edit
     * @name EditDeletePost
     * @summary Delete Post
     * @request DELETE:/api/edit/posts/{id}
     */
    editDeletePost: (id: string, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/edit/posts/${id}`,
        method: "DELETE",
        ...params,
      }),

    /**
     * @description Updating a post requires administrator privileges
     *
     * @tags Edit
     * @name EditUpdatePost
     * @summary Update Post
     * @request PUT:/api/edit/posts/{id}
     */
    editUpdatePost: (
      id: string,
      data: PostEditModel,
      params: RequestParams = {},
    ) =>
      this.request<PostDetailModel, RequestResponse>({
        path: `/api/edit/posts/${id}`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),
  };
  info = {
    /**
     * @description Get Captcha configuration
     *
     * @tags Info
     * @name InfoGetClientCaptchaInfo
     * @summary Get Captcha configuration
     * @request GET:/api/captcha
     */
    infoGetClientCaptchaInfo: (params: RequestParams = {}) =>
      this.request<ClientCaptchaInfoModel, any>({
        path: `/api/captcha`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useInfoGetClientCaptchaInfo: (
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<ClientCaptchaInfoModel, any>(
        doFetch ? `/api/captcha` : null,
        options,
      ),

    mutateInfoGetClientCaptchaInfo: (
      data?: ClientCaptchaInfoModel | Promise<ClientCaptchaInfoModel>,
      options?: MutatorOptions,
    ) => mutate<ClientCaptchaInfoModel>(`/api/captcha`, data, options),

    /**
     * @description Get client configuration
     *
     * @tags Info
     * @name InfoGetClientConfig
     * @summary Get client configuration
     * @request GET:/api/config
     */
    infoGetClientConfig: (params: RequestParams = {}) =>
      this.request<ClientConfig, any>({
        path: `/api/config`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useInfoGetClientConfig: (
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) => useSWR<ClientConfig, any>(doFetch ? `/api/config` : null, options),

    mutateInfoGetClientConfig: (
      data?: ClientConfig | Promise<ClientConfig>,
      options?: MutatorOptions,
    ) => mutate<ClientConfig>(`/api/config`, data, options),

    /**
     * @description Get the latest posts
     *
     * @tags Info
     * @name InfoGetLatestPosts
     * @summary Get the latest posts
     * @request GET:/api/posts/latest
     */
    infoGetLatestPosts: (params: RequestParams = {}) =>
      this.request<PostInfoModel[], any>({
        path: `/api/posts/latest`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useInfoGetLatestPosts: (
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<PostInfoModel[], any>(
        doFetch ? `/api/posts/latest` : null,
        options,
      ),

    mutateInfoGetLatestPosts: (
      data?: PostInfoModel[] | Promise<PostInfoModel[]>,
      options?: MutatorOptions,
    ) => mutate<PostInfoModel[]>(`/api/posts/latest`, data, options),

    /**
     * @description Get post details
     *
     * @tags Info
     * @name InfoGetPost
     * @summary Get post details
     * @request GET:/api/posts/{id}
     */
    infoGetPost: (id: string, params: RequestParams = {}) =>
      this.request<PostDetailModel, RequestResponse>({
        path: `/api/posts/${id}`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useInfoGetPost: (
      id: string,
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<PostDetailModel, RequestResponse>(
        doFetch ? `/api/posts/${id}` : null,
        options,
      ),

    mutateInfoGetPost: (
      id: string,
      data?: PostDetailModel | Promise<PostDetailModel>,
      options?: MutatorOptions,
    ) => mutate<PostDetailModel>(`/api/posts/${id}`, data, options),

    /**
     * @description Get all posts
     *
     * @tags Info
     * @name InfoGetPosts
     * @summary Get all posts
     * @request GET:/api/posts
     */
    infoGetPosts: (params: RequestParams = {}) =>
      this.request<PostInfoModel[], any>({
        path: `/api/posts`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useInfoGetPosts: (options?: SWRConfiguration, doFetch: boolean = true) =>
      useSWR<PostInfoModel[], any>(doFetch ? `/api/posts` : null, options),

    mutateInfoGetPosts: (
      data?: PostInfoModel[] | Promise<PostInfoModel[]>,
      options?: MutatorOptions,
    ) => mutate<PostInfoModel[]>(`/api/posts`, data, options),

    /**
     * @description Create Pow Captcha, valid for 5 minutes
     *
     * @tags Info
     * @name InfoPowChallenge
     * @summary Create Pow Captcha
     * @request GET:/api/captcha/powchallenge
     */
    infoPowChallenge: (params: RequestParams = {}) =>
      this.request<HashPowChallenge, RequestResponse>({
        path: `/api/captcha/powchallenge`,
        method: "GET",
        format: "json",
        ...params,
      }),
    useInfoPowChallenge: (
      options?: SWRConfiguration,
      doFetch: boolean = true,
    ) =>
      useSWR<HashPowChallenge, RequestResponse>(
        doFetch ? `/api/captcha/powchallenge` : null,
        options,
      ),

    mutateInfoPowChallenge: (
      data?: HashPowChallenge | Promise<HashPowChallenge>,
      options?: MutatorOptions,
    ) => mutate<HashPowChallenge>(`/api/captcha/powchallenge`, data, options),
  };
  passkey = {
    /**
     * @description Creates a protected, short-lived ceremony cookie required by POST /api/passkey.
     *
     * @tags Passkey
     * @name PasskeyCreationOptions
     * @summary Confirm the current password and start registering a passkey
     * @request POST:/api/passkey/creation-options
     */
    passkeyCreationOptions: (
      data: PasskeyCreationModel,
      params: RequestParams = {},
    ) =>
      this.request<any, RequestResponse>({
        path: `/api/passkey/creation-options`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        format: "json",
        ...params,
      }),

    /**
     * No description
     *
     * @tags Passkey
     * @name PasskeyList
     * @summary List the current user's passkeys
     * @request GET:/api/passkey
     */
    passkeyList: (params: RequestParams = {}) =>
      this.request<PasskeyModel[], RequestResponse>({
        path: `/api/passkey`,
        method: "GET",
        format: "json",
        ...params,
      }),
    usePasskeyList: (options?: SWRConfiguration, doFetch: boolean = true) =>
      useSWR<PasskeyModel[], RequestResponse>(
        doFetch ? `/api/passkey` : null,
        options,
      ),

    mutatePasskeyList: (
      data?: PasskeyModel[] | Promise<PasskeyModel[]>,
      options?: MutatorOptions,
    ) => mutate<PasskeyModel[]>(`/api/passkey`, data, options),

    /**
     * No description
     *
     * @tags Passkey
     * @name PasskeyLogIn
     * @summary Log in using a passkey
     * @request POST:/api/passkey/login
     */
    passkeyLogIn: (data: PasskeyCredentialModel, params: RequestParams = {}) =>
      this.request<void, RequestResponse>({
        path: `/api/passkey/login`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Passkey
     * @name PasskeyRegister
     * @summary Verify and save a passkey for the current user
     * @request POST:/api/passkey
     */
    passkeyRegister: (
      data: PasskeyRegistrationModel,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse>({
        path: `/api/passkey`,
        method: "POST",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags Passkey
     * @name PasskeyRemove
     * @summary Remove one of the current user's passkeys
     * @request DELETE:/api/passkey/{credentialId}
     */
    passkeyRemove: (credentialId: string, params: RequestParams = {}) =>
      this.request<void, RequestResponse | ProblemDetails>({
        path: `/api/passkey/${credentialId}`,
        method: "DELETE",
        ...params,
      }),

    /**
     * No description
     *
     * @tags Passkey
     * @name PasskeyRename
     * @summary Rename one of the current user's passkeys
     * @request PUT:/api/passkey/{credentialId}
     */
    passkeyRename: (
      credentialId: string,
      data: PasskeyRenameModel,
      params: RequestParams = {},
    ) =>
      this.request<void, RequestResponse | ProblemDetails>({
        path: `/api/passkey/${credentialId}`,
        method: "PUT",
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Creates a protected, short-lived ceremony cookie required by POST /api/passkey/login.
     *
     * @tags Passkey
     * @name PasskeyRequestOptions
     * @summary Start username-less passkey login
     * @request POST:/api/passkey/options
     */
    passkeyRequestOptions: (params: RequestParams = {}) =>
      this.request<any, RequestResponse>({
        path: `/api/passkey/options`,
        method: "POST",
        format: "json",
        ...params,
      }),

    /**
     * No description
     *
     * @tags Passkey
     * @name PasskeyToken
     * @summary Get a CSRF token for passkey operations, including anonymous login
     * @request GET:/api/passkey/token
     */
    passkeyToken: (params: RequestParams = {}) =>
      this.request<PasskeyAntiforgeryModel, RequestResponse>({
        path: `/api/passkey/token`,
        method: "GET",
        format: "json",
        ...params,
      }),
    usePasskeyToken: (options?: SWRConfiguration, doFetch: boolean = true) =>
      useSWR<PasskeyAntiforgeryModel, RequestResponse>(
        doFetch ? `/api/passkey/token` : null,
        options,
      ),

    mutatePasskeyToken: (
      data?: PasskeyAntiforgeryModel | Promise<PasskeyAntiforgeryModel>,
      options?: MutatorOptions,
    ) => mutate<PasskeyAntiforgeryModel>(`/api/passkey/token`, data, options),
  };
}

const api = new Api();
export default api;

export const fetcher = async (
  args: string | [string, Record<string, unknown>],
) => {
  if (typeof args === "string") {
    const response = await api.request({ path: args, format: "json" });
    return response.data;
  } else {
    const [path, query] = args;
    const response = await api.request({ path, query, format: "json" });
    return response.data;
  }
};
