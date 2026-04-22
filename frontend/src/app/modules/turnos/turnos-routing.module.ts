import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { TurnosComponent } from './turnos.component';
import { AuthGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
    { path: '', component: TurnosComponent, canActivate: [AuthGuard] },

];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class TurnosRoutingModule { }
