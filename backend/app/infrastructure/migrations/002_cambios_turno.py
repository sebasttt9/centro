from alembic import op
import sqlalchemy as sa

def upgrade():
    op.create_table('cambios_turno',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('solicitante_id', sa.Integer(), sa.ForeignKey('agentes.id')),
        sa.Column('receptor_id', sa.Integer(), sa.ForeignKey('agentes.id')),
        sa.Column('fecha', sa.TIMESTAMP()),
        sa.Column('motivo_id', sa.Integer(), sa.ForeignKey('motivos.id')),
        sa.Column('creado_en', sa.TIMESTAMP(), server_default=sa.func.now())
    )

def downgrade():
    op.drop_table('cambios_turno')
