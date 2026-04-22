import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './core/services/auth.service';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    standalone: false
})
export class AppComponent {
    constructor(private authService: AuthService, private router: Router) { }

    get showMainNav(): boolean {
        return this.authService.isAuthenticated() && !this.router.url.startsWith('/auth');
    }
}
