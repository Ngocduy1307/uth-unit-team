package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.PolicyVersion;

import java.util.Optional;

@Repository
public interface PolicyVersionRepository extends JpaRepository<PolicyVersion, String> {

    Optional<PolicyVersion> findFirstByIsActiveTrueOrderByCreatedAtDesc();

    Optional<PolicyVersion> findByVersionCode(String versionCode);
}
