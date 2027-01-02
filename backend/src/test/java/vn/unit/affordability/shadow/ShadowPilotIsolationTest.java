package vn.unit.affordability.shadow;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.dossier.controller.DossierController;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.dossier.service.DossierService;
import vn.unit.affordability.financial.repository.CalculationResultRepository;
import vn.unit.affordability.financial.service.IncomeAggregationService;
import vn.unit.affordability.shadow.service.StaffTimeService;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.shadow.ShadowContextHolder;
import vn.unit.affordability.shared.shadow.ShadowTenantFilter;
import vn.unit.affordability.statement.service.StatementService;
import vn.unit.affordability.workflow.service.DossierWorkflowService;

import java.util.List;
import java.util.Optional;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class ShadowPilotIsolationTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private IncomeAggregationService incomeAggregationService;

    @Mock
    private StatementService statementService;

    @Mock
    private CalculationResultRepository calculationResultRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private DossierWorkflowService dossierWorkflowService;

    @Mock
    private StaffTimeService staffTimeService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        DossierService dossierService = new DossierService(
                dossierRepository,
                incomeAggregationService,
                statementService,
                calculationResultRepository,
                auditLogRepository,
                dossierWorkflowService,
                staffTimeService
        );
        mockMvc = MockMvcBuilders.standaloneSetup(new DossierController(dossierService))
                .addFilters(new ShadowTenantFilter())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @AfterEach
    void tearDown() {
        ShadowContextHolder.clear();
    }

    @Test
    @DisplayName("KAN-459: Separates Shadow vs Production lists and blocks cross-tenant access with 403")
    void shouldIsolateShadowAndProductionDossiers() throws Exception {
        Dossier prodDossier = Dossier.builder()
                .id("dos-prod-1")
                .applicationId("APP-PROD-1")
                .applicantId("CUST-1")
                .applicantName("Production Customer")
                .bankCode("VCB")
                .status("DRAFT")
                .isShadow(false)
                .build();

        Dossier shadowDossier = Dossier.builder()
                .id("dos-shadow-1")
                .applicationId("APP-SHADOW-1")
                .applicantId("CUST-2")
                .applicantName("Shadow Customer")
                .bankCode("VCB")
                .status("DRAFT")
                .isShadow(true)
                .shadowTenantId("SHADOW-VCB-01")
                .build();

        when(dossierRepository.findAllByOrderByUpdatedAtDesc()).thenReturn(List.of(prodDossier, shadowDossier));
        when(dossierRepository.findById("dos-shadow-1")).thenReturn(Optional.of(shadowDossier));

        mockMvc.perform(get("/api/v1/dossiers")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value("dos-prod-1"));

        mockMvc.perform(get("/api/v1/dossiers")
                        .param("shadow", "true")
                        .header("X-Actor-Roles", "MAKER")
                        .header("X-Shadow-Mode", "true")
                        .header("X-Shadow-Tenant-Id", "SHADOW-VCB-01"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value("dos-shadow-1"))
                .andExpect(jsonPath("$.data[0].isShadow").value(true));

        mockMvc.perform(get("/api/v1/dossiers/dos-shadow-1")
                        .header("X-Actor-Roles", "MAKER")
                        .header("X-Shadow-Mode", "true")
                        .header("X-Shadow-Tenant-Id", "SHADOW-OTHER-99"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        mockMvc.perform(get("/api/v1/dossiers/dos-shadow-1")
                        .header("X-Actor-Roles", "MAKER")
                        .header("X-Shadow-Mode", "false"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }
}
