import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { BehaviorSubject, Observable, catchError, finalize, map, of, shareReplay, tap } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class AuthService {
    private api = `${environment.apiUrl}/auth`;
    private readonly authFlagKey = 'authenticated';
    private readonly authUserKey = 'auth_user_key';
    private readonly authTokenKey = 'auth_token';
    private readonly sessionValidationTtlMs = 15_000;
    private readonly authState$ = new BehaviorSubject<boolean>(sessionStorage.getItem(this.authFlagKey) === '1');
    private validationInFlight$: Observable<boolean> | null = null;
    private lastValidationAt = 0;

    constructor(private http: HttpClient) { }

    login(username: string, password: string): Observable<any> {
        return this.http.post(`${this.api}/login`, { username, password }, { withCredentials: true }).pipe(
            tap((res: any) => {
                this.setSessionUserKey(username);
                this.setToken((res?.access_token || '').trim());
                this.lastValidationAt = Date.now();
            }),
        );
    }

    getProfile(): Observable<any> {
        return this.http.get(`${this.api}/me`, { withCredentials: true });
    }

    logout(): Observable<any> {
        return this.http.post(`${this.api}/logout`, {}, { withCredentials: true });
    }

    validateSession(force = false): Observable<boolean> {
        const now = Date.now();
        const recentlyValidated = (now - this.lastValidationAt) < this.sessionValidationTtlMs;

        if (!force && recentlyValidated) {
            return of(this.authState$.value);
        }

        if (!force && this.validationInFlight$) {
            return this.validationInFlight$;
        }

        this.validationInFlight$ = this.getProfile().pipe(
            map(() => true),
            tap((isAuthenticated) => {
                this.setAuthenticated(isAuthenticated);
                this.lastValidationAt = Date.now();
            }),
            catchError(() => {
                this.clearSession();
                this.lastValidationAt = Date.now();
                return of(false);
            }),
            finalize(() => {
                this.validationInFlight$ = null;
            }),
            shareReplay(1),
        );

        return this.validationInFlight$;
    }

    setToken(token: string): void {
        const normalized = (token || '').trim();
        const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';

        if (normalized && !isHttps) {
            sessionStorage.setItem(this.authTokenKey, normalized);
        } else {
            sessionStorage.removeItem(this.authTokenKey);
        }
        this.setAuthenticated(true);
    }

    getToken(): string | null {
        return sessionStorage.getItem(this.authTokenKey);
    }

    clearSession(): void {
        this.setAuthenticated(false);
        sessionStorage.removeItem(this.authUserKey);
        sessionStorage.removeItem(this.authTokenKey);
    }

    isAuthenticated(): boolean {
        return this.authState$.value;
    }

    private setAuthenticated(value: boolean): void {
        this.authState$.next(value);
        if (value) {
            sessionStorage.setItem(this.authFlagKey, '1');
        } else {
            sessionStorage.removeItem(this.authFlagKey);
        }
    }

    getSessionUserKey(): string {
        return sessionStorage.getItem(this.authUserKey) || 'anon';
    }

    setSessionUserKey(value: string): void {
        const normalized = (value || '').trim().toLowerCase();
        sessionStorage.setItem(this.authUserKey, normalized || 'anon');
    }

    private decodeJwtPayload(token: string): Record<string, any> | null {
        try {
            const parts = token.split('.');
            if (parts.length < 2) {
                return null;
            }

            const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            const padded = payload.padEnd(payload.length + ((4 - (payload.length % 4)) % 4), '=');
            return JSON.parse(atob(padded));
        } catch {
            return null;
        }
    }
}
