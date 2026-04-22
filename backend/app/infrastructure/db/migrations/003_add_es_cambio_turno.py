from alembic import op
import sqlalchemy as sa

def upgrade():
    op.add_column('horas_mensuales', sa.Column('es_cambio_turno', sa.Boolean(), nullable=True, server_default=sa.false()))

def downgrade():
    op.drop_column('horas_mensuales', 'es_cambio_turno')
