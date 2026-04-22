import { HttpErrorResponse, HttpHandler, HttpRequest } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { JwtInterceptor } from './jwt.interceptor';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';
import { environment } from '../../environments/environment';

describe('JwtInterceptor', () => {
    let authServiceSpy: jasmine.SpyObj<AuthService>;
    let routerSpy: jasmine.SpyObj<Router>;
    let interceptor: JwtInterceptor;

    beforeEach(() => {
        authServiceSpy = jasmine.createSpyObj('AuthService', ['getToken', 'clearSession']);
        routerSpy = jasmine.createSpyObj('Router', ['navigate'], { url: '/dashboard' });
        interceptor = new JwtInterceptor(authServiceSpy, routerSpy);
    });

    it('agrega withCredentials a peticiones API', (done) => {
        const req = new HttpRequest('GET', `${environment.apiUrl}/test`);
        const next: HttpHandler = {
            handle: (r: HttpRequest<any>) => {
                expect(r.withCredentials).toBeTrue();
                return of({} as any);
            },
        };

        interceptor.intercept(req, next).subscribe(() => done());
    });

    it('agrega Authorization Bearer cuando hay token de sesión', (done) => {
        authServiceSpy.getToken.and.returnValue('token_de_prueba');

        const req = new HttpRequest('GET', `${environment.apiUrl}/test`);
        const next: HttpHandler = {
            handle: (r: HttpRequest<any>) => {
                expect(r.headers.get('Authorization')).toBe('Bearer token_de_prueba');
                expect(r.withCredentials).toBeTrue();
                return of({} as any);
            },
        };

        interceptor.intercept(req, next).subscribe(() => done());
    });

    it('agrega encabezado CSRF en métodos mutables', (done) => {
        spyOnProperty(document, 'cookie', 'get').and.returnValue(`${environment.csrfCookieName}=token123`);

        const req = new HttpRequest('POST', `${environment.apiUrl}/test`, { ok: true });
        const next: HttpHandler = {
            handle: (r: HttpRequest<any>) => {
                expect(r.headers.get(environment.csrfHeaderName)).toBe('token123');
                expect(r.withCredentials).toBeTrue();
                return of({} as any);
            },
        };

        interceptor.intercept(req, next).subscribe(() => done());
    });

    it('limpia sesión y redirecciona en 401', (done) => {
        const req = new HttpRequest('GET', `${environment.apiUrl}/test`);
        const next: HttpHandler = {
            handle: () => throwError(() => new HttpErrorResponse({ status: 401 })),
        };

        interceptor.intercept(req, next).subscribe({
            error: () => {
                expect(authServiceSpy.clearSession).toHaveBeenCalled();
                expect(routerSpy.navigate).toHaveBeenCalledWith(['/auth/login']);
                done();
            },
        });
    });
});
