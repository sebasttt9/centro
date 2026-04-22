import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

describe('AuthService', () => {
    let service: AuthService;
    let httpMock: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
    imports: [],
    providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
});
        service = TestBed.inject(AuthService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('usa /auth/me para perfil', () => {
        service.getProfile().subscribe();
        const req = httpMock.expectOne('/api/auth/me');
        expect(req.request.method).toBe('GET');
        req.flush({});
    });

    it('no autenticado cuando la bandera no está presente', () => {
        sessionStorage.removeItem('authenticated');
        expect(service.isAuthenticated()).toBeFalse();
    });

    it('setToken establece la bandera de sesión', () => {
        sessionStorage.removeItem('authenticated');
        service.setToken('ignorado');
        expect(service.isAuthenticated()).toBeTrue();
        sessionStorage.removeItem('authenticated');
    });

    it('clearSession elimina la bandera de sesión', () => {
        sessionStorage.setItem('authenticated', '1');
        service.clearSession();
        expect(service.isAuthenticated()).toBeFalse();
    });
});
