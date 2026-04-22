
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DashboardRoutingModule } from './dashboard-routing.module';
import { CurrencyPipe, JsonPipe } from '@angular/common';
import { DashboardComponent } from './dashboard.component';

@NgModule({
    declarations: [DashboardComponent],
    imports: [CommonModule, FormsModule, RouterModule, DashboardRoutingModule],
    providers: [CurrencyPipe, JsonPipe],
    exports: [DashboardComponent]
})
export class DashboardModule { }
