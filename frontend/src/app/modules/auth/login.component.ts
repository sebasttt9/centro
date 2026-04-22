import { Component } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { HttpErrorResponse } from '@angular/common/http';

@Component({
    selector: 'app-login',
    templateUrl: './login.component.html',
    styleUrls: ['./login.component.css'],
    standalone: false
})
export class LoginComponent {
    username = '';
    password = '';
    error = '';
    private returnUrl = '/dashboard';

    constructor(
        private authService: AuthService,
        private router: Router,
        private route: ActivatedRoute
    ) {
        const requestedUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        this.returnUrl = requestedUrl || '/dashboard';

        this.authService.validateSession().subscribe((isAuthenticated) => {
            if (isAuthenticated) {
                this.router.navigateByUrl('/dashboard');
            }
        });
    }

    login() {
        this.authService.login(this.username, this.password).subscribe({
            next: (res) => {
                this.authService.setToken(res?.access_token || '');
                this.router.navigateByUrl(this.returnUrl);
            },
            error: (err: HttpErrorResponse) => {
                if (err?.status === 429) {
                    this.error = 'Demasiados intentos. Intente nuevamente más tarde.';
                    return;
                }
                if (err?.status === 503) {
                    this.error = 'Servicio temporalmente no disponible. Intente en unos minutos.';
                    return;
                }
                this.error = 'Credenciales incorrectas';
            }
        });
    }
}
