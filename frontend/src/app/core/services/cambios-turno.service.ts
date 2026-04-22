import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface CambioTurno {
    id?: number;
    solicitante_id: number;
    receptor_id: number;
    fecha: string;
    motivo_id?: number;
    creado_en?: string;
}

export interface CambioTurnoDirectoPayload {
    solicitante_id: number;
    receptor_id: number;
    anio: number;
    mes: number;
    dia: number;
    modulo_calendario: string;
    motivo_id?: number;
    tipo_cambio?: 'operador' | 'empresa';
}

@Injectable({ providedIn: 'root' })
export class CambiosTurnoService {
    private apiUrl = `${environment.apiUrl}/cambios-turno/`;

    constructor(private http: HttpClient) { }

    getAll(): Observable<CambioTurno[]> {
        return this.http.get<CambioTurno[]>(this.apiUrl);
    }

    create(cambio: CambioTurno): Observable<CambioTurno> {
        return this.http.post<CambioTurno>(this.apiUrl, cambio);
    }

    intercambioDirecto(payload: CambioTurnoDirectoPayload): Observable<any> {
        return this.http.post<any>(`${this.apiUrl}directo`, payload);
    }
}
