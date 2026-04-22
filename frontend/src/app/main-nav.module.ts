import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { RouterModule } from '@angular/router';
import { MainNavComponent } from './main-nav.component';

@NgModule({
    declarations: [MainNavComponent],
    imports: [BrowserModule, RouterModule],
    exports: [MainNavComponent]
})
export class MainNavModule { }
