package vn.unit.affordability.financial.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import vn.unit.affordability.financial.dto.FrozenPolicySnapshot;
import vn.unit.affordability.financial.dto.PolicyParameters;
import vn.unit.affordability.financial.exception.VersionConflictException;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Manages immutable freezing of policy_version and threshold parameters at Maker submit time
 * (Jira KAN-365, RFP AFF 07, DAT 04, KAN-89 p. 3).
 */
@Service
@RequiredArgsConstructor
public class PolicyFreezeService {

    private final InputFingerprintService fingerprintService;
    private final Map<String, FrozenPolicySnapshot> frozenStore = new ConcurrentHashMap<>();

    public FrozenPolicySnapshot freezeAtMakerSubmit(
            String dossierId,
            int analysisVersion,
            PolicyParameters policy,
            String makerId) {

        if (dossierId == null || dossierId.isBlank()) {
            throw new IllegalArgumentException("dossierId is required to freeze policy");
        }
        if (policy == null || policy.getPolicyVersion() == null || policy.getPolicyVersion().isBlank()) {
            throw new IllegalArgumentException("Valid PolicyParameters with policyVersion are required");
        }
        if (makerId == null || makerId.isBlank()) {
            throw new IllegalArgumentException("makerId is required to freeze policy");
        }

        String key = buildKey(dossierId, analysisVersion);
        String policyHash = fingerprintService.computeInputHash(policy);

        FrozenPolicySnapshot existing = frozenStore.get(key);
        if (existing != null) {
            if (existing.getPolicyHash().equals(policyHash)) {
                return existing;
            }
            throw new VersionConflictException(
                    "VERSION_CONFLICT: Policy is already frozen for dossier " + dossierId
                            + " version " + analysisVersion + " (policyVersion=" + existing.getPolicyVersion()
                            + "). Reopen dossier to increment version before changing policy.");
        }

        FrozenPolicySnapshot snapshot = FrozenPolicySnapshot.builder()
                .dossierId(dossierId)
                .analysisVersion(analysisVersion)
                .policyVersion(policy.getPolicyVersion())
                .productVersion(policy.getProductVersion())
                .policyHash(policyHash)
                .frozenParameters(policy)
                .submittedBy(makerId.trim())
                .frozenAt(OffsetDateTime.now())
                .build();

        frozenStore.put(key, snapshot);
        return snapshot;
    }

    public Optional<FrozenPolicySnapshot> getFrozenPolicy(String dossierId, int analysisVersion) {
        return Optional.ofNullable(frozenStore.get(buildKey(dossierId, analysisVersion)));
    }

    public boolean isFrozen(String dossierId, int analysisVersion) {
        return frozenStore.containsKey(buildKey(dossierId, analysisVersion));
    }

    private String buildKey(String dossierId, int analysisVersion) {
        return dossierId + "::v" + analysisVersion;
    }
}
