import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from './core/guards/auth.guard';
import { GuestGuard } from './core/guards/guest.guard';

const routes: Routes = [
    { path: 'agentes', canMatch: [AuthGuard], loadChildren: () => import('./modules/agentes/agentes.module').then(m => m.AgentesModule) },
    { path: 'turnos', canMatch: [AuthGuard], loadChildren: () => import('./modules/turnos/turnos.module').then(m => m.TurnosModule) },
    { path: 'dashboard', canMatch: [AuthGuard], loadChildren: () => import('./modules/dashboard/dashboard.module').then(m => m.DashboardModule) },
    { path: 'auth', canMatch: [GuestGuard], loadChildren: () => import('./modules/auth/auth.module').then(m => m.AuthModule) },
    { path: 'asignacion', canMatch: [AuthGuard], loadChildren: () => import('./modules/asignacion/asignacion.module').then(m => m.AsignacionModule) },
    // Gestión de franjas (cálculo de horas)
    { path: 'calculo-horas', canMatch: [AuthGuard], loadComponent: () => import('./modules/calculo-horas/calculo-horas.component').then(m => m.CalculoHorasComponent) },
    { path: 'reportes-operador', canMatch: [AuthGuard], loadComponent: () => import('./modules/reportes-operador/reportes-operador.component').then(m => m.ReportesOperadorComponent) },
    { path: 'sobretiempos', canMatch: [AuthGuard], loadComponent: () => import('./modules/sobretiempos/sobretiempos.component').then(m => m.SobretiemposComponent) },
    { path: 'correos-historial', canMatch: [AuthGuard], loadComponent: () => import('./modules/correos-historial/correos-historial.component').then(m => m.CorreosHistorialComponent) },
    // Nuevas páginas (ocultas por ahora, se mostrarán cuando se indique)
    { path: 'calidad', canMatch: [AuthGuard], loadComponent: () => import('./modules/calidad/calidad.component').then(m => m.CalidadComponent) },
    { path: 'produccion', canMatch: [AuthGuard], loadComponent: () => import('./modules/produccion/produccion.component').then(m => m.ProduccionComponent) },
    { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
    { path: '**', redirectTo: 'dashboard' }
];

@NgModule({
    imports: [RouterModule.forRoot(routes, {
        scrollPositionRestoration: 'enabled',
        anchorScrolling: 'enabled',
    }),],
    exports: [RouterModule,]
})
export class AppRoutingModule { }
