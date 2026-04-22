import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { FranjaHoraria } from '../models/models';

export interface FranjaHorariaCreate {
    nombre: string;
    hora_inicio: string;   // "HH:MM"
    hora_fin: string;      // "HH:MM"
    orden: number;
    activo?: boolean;
}

export interface FranjaHorariaUpdate {
    nombre?: string;
    hora_inicio?: string;
    hora_fin?: string;
    orden?: number;
    activo?: boolean;
}

@Injectable({ providedIn: 'root' })
export class FranjasHorariasService {
    private api = `${environment.apiUrl}/franjas-horarias/`;

    constructor(private http: HttpClient) { }

    getAll(soloActivas = false): Observable<FranjaHoraria[]> {
        return this.http.get<FranjaHoraria[]>(this.api, {
            params: { solo_activas: String(soloActivas) },
        });
    }

    create(data: FranjaHorariaCreate): Observable<FranjaHoraria> {
        return this.http.post<FranjaHoraria>(this.api, data);
    }

    update(id: number, data: FranjaHorariaUpdate): Observable<FranjaHoraria> {
        return this.http.put<FranjaHoraria>(`${this.api}${id}`, data);
    }

    delete(id: number): Observable<void> {
        return this.http.delete<void>(`${this.api}${id}`);
    }
}
