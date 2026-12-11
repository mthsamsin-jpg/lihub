// Motor do Robô Turbo 2.0 no servidor: o mesmo código usado no navegador
// (site/js/robo-motor.js), para as regras e a trava do piso serem uma só.
import '../../site/js/robo-motor.js';
import '../../site/js/robo-regras.js'; // Etapa 3 (retentativa, só com flag)
import '../../site/js/robo-motor-v2.js'; // flag ROBO_MOTOR_V2 (Disputa usa se ligada)

export const { STATUS, FASES, FASES_DE_LANCE, MARGEM_LC123, ehMeEpp, validarLimites, decidir, ordenarRanking, preferenciaLC123, Disputa, SalaSimulada, centavos } = globalThis.LHRobo;
