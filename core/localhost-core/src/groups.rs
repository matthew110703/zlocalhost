//! Cross-project Groups: named sets of Services from any Projects, started in
//! cross-project dependency order, stopped without disturbing Services still
//! needed by another running Group, and exportable as path-free YAML.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{Id, Key, LocalhostError, Project};

const FILE_NAME: &str = "groups.json";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Group {
    pub id: Id,
    pub name: String,
    pub key: Key,
    pub members: Vec<GroupMember>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open_url_after_start: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct GroupMember {
    pub project_id: Id,
    pub service_id: Id,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checkout_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_branch: Option<String>,
    /// Service IDs (from any Project in this Group) that must start first.
    #[serde(default)]
    pub depends_on: Vec<Id>,
    /// Optional environment variable overrides for this member in this Group
    /// (used in Stage 5 to point host apps at secondary remote ports).
    #[serde(default)]
    pub env_overrides: std::collections::BTreeMap<String, String>,
}

impl Group {
    /// Returns the member Service IDs in topological start order.
    pub fn start_order(&self) -> Result<Vec<Id>, LocalhostError> {
        let member_ids: HashSet<Id> = self.members.iter().map(|m| m.service_id).collect();
        let mut indegree: HashMap<Id, usize> = self.members.iter().map(|m| (m.service_id, 0)).collect();
        let mut dependents: HashMap<Id, Vec<Id>> = HashMap::new();

        for m in &self.members {
            for dep in &m.depends_on {
                if member_ids.contains(dep) {
                    *indegree.entry(m.service_id).or_default() += 1;
                    dependents.entry(*dep).or_default().push(m.service_id);
                }
            }
        }

        let mut queue: VecDeque<Id> = self
            .members
            .iter()
            .filter(|m| indegree.get(&m.service_id).copied().unwrap_or(0) == 0)
            .map(|m| m.service_id)
            .collect();

        let mut order = Vec::with_capacity(self.members.len());
        while let Some(id) = queue.pop_front() {
            order.push(id);
            if let Some(nexts) = dependents.get(&id) {
                for next in nexts {
                    let deg = indegree.get_mut(next).unwrap();
                    *deg -= 1;
                    if *deg == 0 {
                        queue.push_back(*next);
                    }
                }
            }
        }

        if order.len() != self.members.len() {
            return Err(LocalhostError::DependencyCycle(vec![self.key.clone()]));
        }
        Ok(order)
    }

    /// Returns the Services in this Group that can be stopped without
    /// interrupting any other currently active Group.
    pub fn stoppable_services(&self, other_active_groups: &[Group]) -> Vec<Id> {
        let still_needed: HashSet<Id> =
            other_active_groups.iter().flat_map(|g| g.members.iter().map(|m| m.service_id)).collect();
        let mut order = self.start_order().unwrap_or_else(|_| self.members.iter().map(|m| m.service_id).collect());
        order.reverse();
        order.into_iter().filter(|id| !still_needed.contains(id)).collect()
    }

    /// Exports this Group as path-free YAML referencing Projects and Services
    /// by Key so it can be shared with teammates.
    pub fn export_yaml(&self, projects: &[Project]) -> String {
        let mut out = String::new();
        out.push_str("zlocalhost_group: 1\n");
        out.push_str(&format!("name: {}\n", self.name));
        out.push_str(&format!("key: {}\n", self.key));
        if let Some(url) = &self.open_url_after_start {
            out.push_str(&format!("open_url: {url}\n"));
        }
        out.push_str("members:\n");
        for m in &self.members {
            let proj = projects.iter().find(|p| p.id == m.project_id);
            let svc = proj.and_then(|p| p.service(m.service_id));
            let p_key = proj.map(|p| p.key.as_str()).unwrap_or("unknown");
            let s_key = svc.map(|s| s.key.as_str()).unwrap_or("unknown");
            out.push_str(&format!("  - project: {p_key}\n"));
            out.push_str(&format!("    service: {s_key}\n"));
            if let Some(branch) = &m.expected_branch {
                out.push_str(&format!("    branch: {branch}\n"));
            }
        }
        out
    }
}

pub struct GroupStore {
    path: PathBuf,
}

impl GroupStore {
    pub fn open(storage_root: &Path) -> GroupStore {
        GroupStore { path: storage_root.join(FILE_NAME) }
    }

    pub fn list(&self) -> Vec<Group> {
        fs::read(&self.path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    fn write(&self, groups: &[Group]) -> Result<(), LocalhostError> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| LocalhostError::PersistenceFailed {
                path: self.path.display().to_string(),
                reason: e.to_string(),
            })?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(groups).expect("serialize groups");
        fs::write(&tmp, bytes).and_then(|()| fs::rename(&tmp, &self.path)).map_err(|e| {
            LocalhostError::PersistenceFailed { path: self.path.display().to_string(), reason: e.to_string() }
        })
    }

    pub fn save(&self, group: Group) -> Result<Vec<Group>, LocalhostError> {
        let mut groups = self.list();
        if let Some(existing) = groups.iter_mut().find(|g| g.id == group.id) {
            *existing = group;
        } else {
            groups.push(group);
        }
        self.write(&groups)?;
        Ok(groups)
    }

    pub fn remove(&self, id: Id) -> Result<Vec<Group>, LocalhostError> {
        let mut groups = self.list();
        groups.retain(|g| g.id != id);
        self.write(&groups)?;
        Ok(groups)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_cross_project_members_and_preserves_shared_services_on_stop() {
        let (p1, p2) = (Id::new(), Id::new());
        let (db, api, web) = (Id::new(), Id::new(), Id::new());
        let group_a = Group {
            id: Id::new(),
            name: "Bus Booking".into(),
            key: Key::new("bus-booking").unwrap(),
            members: vec![
                GroupMember {
                    project_id: p2,
                    service_id: web,
                    checkout_path: None,
                    expected_branch: Some("main".into()),
                    depends_on: vec![api],
                    env_overrides: Default::default(),
                },
                GroupMember {
                    project_id: p1,
                    service_id: db,
                    checkout_path: None,
                    expected_branch: None,
                    depends_on: vec![],
                    env_overrides: Default::default(),
                },
                GroupMember {
                    project_id: p1,
                    service_id: api,
                    checkout_path: None,
                    expected_branch: None,
                    depends_on: vec![db],
                    env_overrides: Default::default(),
                },
            ],
            open_url_after_start: Some("http://localhost:3000".into()),
        };

        assert_eq!(group_a.start_order().unwrap(), vec![db, api, web]);

        // Group B also uses `db`: stopping Group A must leave `db` running.
        let group_b = Group {
            id: Id::new(),
            name: "Admin".into(),
            key: Key::new("admin").unwrap(),
            members: vec![GroupMember {
                project_id: p1,
                service_id: db,
                checkout_path: None,
                expected_branch: None,
                depends_on: vec![],
                env_overrides: Default::default(),
            }],
            open_url_after_start: None,
        };
        assert_eq!(group_a.stoppable_services(&[group_b]), vec![web, api]);
    }
}
