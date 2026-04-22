import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { AuthService } from './core/services/auth.service';
import { DashboardService } from './core/services/dashboard.service';
import { CALENDAR_MODULES } from './core/models/calendar-modules';

@Component({
    selector: 'app-main-nav',
    templateUrl: './main-nav.component.html',
    styleUrls: ['./main-nav.component.css'],
    standalone: false
})
export class MainNavComponent implements OnInit, OnDestroy {
    totalNotificaciones = 0;
    notificaciones: any[] = [];
    mostrarNotificaciones = false;
    readonly calendarModules = CALENDAR_MODULES;
    private notificationsTimer: any;
    private routerEventsSub: any;

    constructor(
        private authService: AuthService,
        private router: Router,
        private dashboardService: DashboardService,
    ) { }

    ngOnInit(): void {
        this.cargarNotificaciones();
        this.notificationsTimer = setInterval(() => this.cargarNotificaciones(), 30000);
        this.routerEventsSub = this.router.events.subscribe((event) => {
            if (event instanceof NavigationStart) {
                this.mostrarNotificaciones = false;
            }
        });
    }

    ngOnDestroy(): void {
        if (this.notificationsTimer) {
            clearInterval(this.notificationsTimer);
        }
        if (this.routerEventsSub) {
            this.routerEventsSub.unsubscribe();
        }
    }

    toggleNotificaciones(event: Event): void {
        event.preventDefault();
        this.mostrarNotificaciones = !this.mostrarNotificaciones;
    }

    onNotificacionesMouseEnter(): void {
        this.mostrarNotificaciones = true;
    }

    onNotificacionesMouseLeave(): void {
        this.mostrarNotificaciones = false;
    }

    private cargarNotificaciones(): void {
        this.dashboardService.getNotificaciones().subscribe({
            next: (data) => {
                this.totalNotificaciones = Number(data?.total || 0);
                this.notificaciones = data?.items || [];
            },
            error: () => {
                this.totalNotificaciones = 0;
                this.notificaciones = [];
            }
        });
    }

    getModuloNombre(modulo: string): string {
        return this.calendarModules.find((m) => m.key === modulo)?.label || modulo;
    }

    logout(event?: Event): void {
        event?.preventDefault();
        this.authService.logout().subscribe({
            complete: () => {
                this.authService.clearSession();
                this.router.navigate(['/auth/login']);
            },
            error: () => {
                this.authService.clearSession();
                this.router.navigate(['/auth/login']);
            }
        });
    }
}
