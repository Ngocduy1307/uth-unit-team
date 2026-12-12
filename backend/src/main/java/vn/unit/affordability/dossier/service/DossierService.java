package vn.unit.affordability.dossier.service;

import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.dto.CreateDossierRequest;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.dto.UpdateDossierStatusRequest;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;
import vn.unit.affordability.shared.security.service.CustomUserDetails;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class DossierService {

    private final DossierRepository dossierRepository;

    @Transactional
    public DossierResponse createDossier(CreateDossierRequest request) {
        String applicationId = (request.getApplicationId() != null && !request.getApplicationId().isBlank())
                ? request.getApplicationId().trim()
                : "MANUAL-" + System.currentTimeMillis();

        if (dossierRepository.existsByApplicationId(applicationId)) {
            throw new BusinessValidationException("Application ID already exists: " + applicationId);
        }

        String bankCode = (request.getBankCode() != null && !request.getBankCode().isBlank())
                ? request.getBankCode().trim()
                : "MANUAL";

        String makerId = (request.getMakerId() != null && !request.getMakerId().isBlank())
                ? request.getMakerId().trim()
                : resolveCurrentMakerId();

        String intakeSource = (request.getIntakeSource() != null && !request.getIntakeSource().isBlank())
                ? request.getIntakeSource().trim()
                : (request.getExternalCaseId() != null && !request.getExternalCaseId().isBlank() ? "DATA_AI" : "MANUAL");

        Dossier dossier = Dossier.builder()
                .id(UUID.randomUUID().toString())
                .applicationId(applicationId)
                .applicantId(request.getApplicantId().trim())
                .applicantName(request.getApplicantName().trim())
                .bankCode(bankCode)
                .makerId(makerId)
                .loanProduct(request.getLoanProduct() != null && !request.getLoanProduct().isBlank()
                        ? request.getLoanProduct()
                        : "PERSONAL_UNSECURED")
                .requestedAmount(request.getRequestedAmount())
                .requestedTenorMonths(request.getRequestedTenorMonths())
                .proposedInterestRate(request.getProposedInterestRate() != null
                        ? request.getProposedInterestRate()
                        : new BigDecimal("8.50"))
                .monthlyDeclaredLivingExpense(request.getMonthlyDeclaredLivingExpense() != null
                        ? request.getMonthlyDeclaredLivingExpense()
                        : BigDecimal.ZERO)
                .declaredMonthlyIncome(request.getDeclaredMonthlyIncome())
                .externalCaseId(request.getExternalCaseId())
                .intakeSource(intakeSource)
                .build();
        return toResponse(dossierRepository.save(dossier));
    }

    public DossierResponse getDossierById(String id) {
        return dossierRepository.findById(id)
                .map(this::toResponse)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
    }

    public List<DossierResponse> getDossiersByApplicantId(String applicantId) {
        return dossierRepository.findByApplicantId(applicantId)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<DossierResponse> getDossiersByStatus(String status) {
        return dossierRepository.findByStatus(status)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public DossierResponse updateStatus(String id, UpdateDossierStatusRequest request) {
        Dossier dossier = dossierRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + id));
        dossier.setStatus(request.getStatus());
        if (request.getCheckerId() != null) {
            dossier.setCheckerId(request.getCheckerId());
        }
        return toResponse(dossierRepository.save(dossier));
    }

    private String resolveCurrentMakerId() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated()) {
            if (auth.getPrincipal() instanceof CustomUserDetails details) {
                return details.getEmployeeId();
            }
            if (auth.getName() != null && !"anonymousUser".equals(auth.getName())) {
                return auth.getName();
            }
        }
        return "maker01";
    }

    private DossierResponse toResponse(Dossier d) {
        return DossierResponse.builder()
                .id(d.getId())
                .applicationId(d.getApplicationId())
                .applicantId(d.getApplicantId())
                .applicantName(d.getApplicantName())
                .bankCode(d.getBankCode())
                .status(d.getStatus())
                .makerId(d.getMakerId())
                .checkerId(d.getCheckerId())
                .analysisDate(d.getAnalysisDate())
                .loanProduct(d.getLoanProduct())
                .requestedAmount(d.getRequestedAmount())
                .requestedTenorMonths(d.getRequestedTenorMonths())
                .proposedInterestRate(d.getProposedInterestRate())
                .monthlyDeclaredLivingExpense(d.getMonthlyDeclaredLivingExpense())
                .declaredMonthlyIncome(d.getDeclaredMonthlyIncome())
                .externalCaseId(d.getExternalCaseId())
                .intakeSource(d.getIntakeSource())
                .createdAt(d.getCreatedAt())
                .updatedAt(d.getUpdatedAt())
                .build();
    }
}
